// Package reports takes drivers' reports of whether a charger worked.
//
// There are no accounts. A browser keeps a random device id, and a report
// is tied to an HMAC of it and of the network it came from, so one device
// counts once per station and nobody can flood the map. Only each
// device's latest report on a station becomes a status signal.
package reports

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"fmt"
	"net/netip"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/status"
)

// Problems a driver can name when a charger did not work.
var Problems = []string{"offline", "payment", "damaged", "other"}

type Report struct {
	Outcome string // status.Working or status.Broken
	Problem string // one of Problems, with Broken only; "" when not given
}

// Origin says where a report came from without saying who sent it.
type Origin struct {
	Device  []byte
	Network []byte
}

// Limit allows at most Max reports in any window of Per.
type Limit struct {
	Per time.Duration
	Max int
}

type Limits struct {
	Device  []Limit
	Network []Limit // a phone network puts many drivers behind one address
	Station Limit   // one device on one station
}

var DefaultLimits = Limits{
	Device:  []Limit{{Per: time.Hour, Max: 10}, {Per: 24 * time.Hour, Max: 30}},
	Network: []Limit{{Per: time.Hour, Max: 60}, {Per: 24 * time.Hour, Max: 300}},
	Station: Limit{Per: 24 * time.Hour, Max: 6},
}

// RateLimited is returned when a report would go over a limit.
type RateLimited struct {
	RetryAfter time.Duration
}

func (e *RateLimited) Error() string {
	return fmt.Sprintf("too many reports; retry after %s", e.RetryAfter)
}

var ErrNothingToWithdraw = errors.New("no recent report to withdraw")

// A report can be taken back for this long, for a mistaken tap.
const withdrawWindow = time.Hour

// Networks are forgotten after this; the longest limit window is a day.
const networkKept = 48 * time.Hour

type Service struct {
	db     *pgxpool.Pool
	secret []byte
	limits Limits
}

func New(db *pgxpool.Pool, secret []byte, limits Limits) *Service {
	return &Service{db: db, secret: secret, limits: limits}
}

// Origin hashes a device id and a client address. An IPv6 address is cut
// to its /64, which is usually one household or one phone.
func (s *Service) Origin(device, addr string) Origin {
	network := addr
	if ip, err := netip.ParseAddr(addr); err == nil {
		if ip.Is4In6() {
			ip = ip.Unmap()
		}
		if ip.Is6() {
			ip = netip.PrefixFrom(ip, 64).Masked().Addr()
		}
		network = ip.String()
	}
	return Origin{Device: s.hash("device", device), Network: s.hash("network", network)}
}

func (s *Service) hash(kind, v string) []byte {
	m := hmac.New(sha256.New, s.secret)
	m.Write([]byte(kind + "\x00" + v))
	return m.Sum(nil)[:16]
}

// Submit records a report and recomputes the station's status.
func (s *Service) Submit(ctx context.Context, station string, r Report, o Origin, now time.Time) error {
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		// Two requests from one device or network must not both pass the
		// count below. The device lock is always taken first, so two
		// requests never wait on each other in a cycle.
		for i, key := range [][]byte{o.Device, o.Network} {
			if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock($1, hashtext(encode($2, 'hex')))`, i+1, key); err != nil {
				return err
			}
		}
		if err := s.check(ctx, tx, station, o, now); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO reports (station_id, outcome, problem, device, network, created_at)
			VALUES ($1, $2, nullif($3, ''), $4, $5, $6)`,
			station, r.Outcome, r.Problem, o.Device, o.Network, now); err != nil {
			return err
		}
		return rebuild(ctx, tx, station)
	})
	if err != nil {
		return err
	}
	_, err = status.Sweep(ctx, s.db, now, station)
	return err
}

// Withdraw takes back the device's latest report on the station, if it
// was sent in the last hour. Its report before that, if any, counts again.
func (s *Service) Withdraw(ctx context.Context, station string, o Origin, now time.Time) error {
	err := pgx.BeginFunc(ctx, s.db, func(tx pgx.Tx) error {
		tag, err := tx.Exec(ctx, `
			UPDATE reports SET withdrawn_at = $3
			WHERE id = (
				SELECT id FROM reports
				WHERE station_id = $1 AND device = $2 AND withdrawn_at IS NULL AND created_at > $4
				ORDER BY created_at DESC LIMIT 1)`,
			station, o.Device, now, now.Add(-withdrawWindow))
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return ErrNothingToWithdraw
		}
		return rebuild(ctx, tx, station)
	})
	if err != nil {
		return err
	}
	_, err = status.Sweep(ctx, s.db, now, station)
	return err
}

// Purge forgets the network of reports older than two days.
func (s *Service) Purge(ctx context.Context, now time.Time) (int64, error) {
	tag, err := s.db.Exec(ctx, `
		UPDATE reports SET network = NULL WHERE network IS NOT NULL AND created_at < $1`,
		now.Add(-networkKept))
	return tag.RowsAffected(), err
}

// check returns RateLimited if one more report would break a limit.
// Withdrawn reports still count, so undoing does not earn another try.
func (s *Service) check(ctx context.Context, tx pgx.Tx, station string, o Origin, now time.Time) error {
	type window struct {
		limit Limit
		where string
		args  []any
	}
	var windows []window
	for _, l := range s.limits.Device {
		windows = append(windows, window{l, `device = $2`, []any{o.Device}})
	}
	for _, l := range s.limits.Network {
		windows = append(windows, window{l, `network = $2`, []any{o.Network}})
	}
	windows = append(windows, window{s.limits.Station, `device = $2 AND station_id = $3`, []any{o.Device, station}})

	var wait time.Duration
	for _, w := range windows {
		if w.limit.Max <= 0 {
			continue
		}
		// The oldest report still inside the window; once it leaves, there
		// is room for one more.
		var n int
		var oldest *time.Time
		args := append([]any{now.Add(-w.limit.Per)}, w.args...)
		if err := tx.QueryRow(ctx, `
			SELECT count(*), min(created_at) FROM (
				SELECT created_at FROM reports WHERE created_at > $1 AND `+w.where+`
				ORDER BY created_at DESC LIMIT `+fmt.Sprint(w.limit.Max)+`) recent`,
			args...).Scan(&n, &oldest); err != nil {
			return err
		}
		if n >= w.limit.Max && oldest != nil {
			wait = max(wait, oldest.Add(w.limit.Per).Sub(now))
		}
	}
	if wait > 0 {
		return &RateLimited{RetryAfter: wait}
	}
	return nil
}

// rebuild replaces the station's report signals with each device's latest
// report that has not been withdrawn.
func rebuild(ctx context.Context, tx pgx.Tx, station string) error {
	if _, err := tx.Exec(ctx, `DELETE FROM status_signals WHERE station_id = $1 AND kind = 'report'`, station); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `
		INSERT INTO status_signals (station_id, kind, status, source, note, observed_at)
		SELECT station_id, 'report', outcome, 'driver', problem, created_at
		FROM (
			SELECT DISTINCT ON (device) station_id, outcome, problem, created_at
			FROM reports WHERE station_id = $1 AND withdrawn_at IS NULL
			ORDER BY device, created_at DESC) latest`, station)
	return err
}
