package reports_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/status"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

var now = time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)

var secret = []byte("test secret, not for production use")

func newStation(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var b [4]byte
	_, _ = rand.Read(b[:])
	var id string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO stations (slug, name, name_norm, lat, lon)
		VALUES ($1, 'Report test', 'report test', 11.0, 76.9) RETURNING id::text`,
		"report-test-"+hex.EncodeToString(b[:])).Scan(&id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM stations WHERE id = $1`, id) })
	return id
}

// origin gives each test its own device and network, so limits from one
// test never reach another.
func origin(s *reports.Service, t *testing.T, network string) reports.Origin {
	t.Helper()
	var b [12]byte
	_, _ = rand.Read(b[:])
	return s.Origin(hex.EncodeToString(b[:]), network)
}

func randomIP() string {
	var b [2]byte
	_, _ = rand.Read(b[:])
	return fmt.Sprintf("10.9.%d.%d", b[0], b[1])
}

type signal struct{ status, note string }

func reportSignals(t *testing.T, pool *pgxpool.Pool, station string) []signal {
	t.Helper()
	rows, err := pool.Query(context.Background(), `
		SELECT status, coalesce(note, '') FROM status_signals
		WHERE station_id = $1 AND kind = 'report' AND source = 'driver' ORDER BY observed_at`, station)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []signal
	for rows.Next() {
		var s signal
		if err := rows.Scan(&s.status, &s.note); err != nil {
			t.Fatal(err)
		}
		out = append(out, s)
	}
	return out
}

func summaryOf(t *testing.T, pool *pgxpool.Pool, station string) (summary, lastKnown string) {
	t.Helper()
	if err := pool.QueryRow(context.Background(), `
		SELECT summary, coalesce(last_known, '') FROM station_status WHERE station_id = $1`, station,
	).Scan(&summary, &lastKnown); err != nil {
		t.Fatal(err)
	}
	return summary, lastKnown
}

var working = reports.Report{Outcome: status.Working}

func TestSubmitCountsEachDeviceOnce(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.DefaultLimits)
	station := newStation(t, pool)
	a, b := origin(s, t, randomIP()), origin(s, t, randomIP())

	if err := s.Submit(ctx, station, working, a, now.Add(-2*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.Submit(ctx, station, reports.Report{Outcome: status.Broken, Problem: "payment"}, a, now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	got := reportSignals(t, pool, station)
	if len(got) != 1 || got[0] != (signal{status.Broken, "payment"}) {
		t.Fatalf("after a device changed its report: %+v, want its latest only", got)
	}
	if sum, last := summaryOf(t, pool, station); sum != status.Unknown || last != status.Broken {
		t.Errorf("one broken report: %s, last %s; want unknown, last broken", sum, last)
	}

	if err := s.Submit(ctx, station, working, b, now); err != nil {
		t.Fatal(err)
	}
	if got := reportSignals(t, pool, station); len(got) != 2 {
		t.Errorf("two devices: %+v", got)
	}
	if _, last := summaryOf(t, pool, station); last != status.Working {
		t.Errorf("newest report said working, last known %s", last)
	}
}

func TestTwoDevicesConfirmIt(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.DefaultLimits)
	station := newStation(t, pool)

	for i := range 2 {
		if err := s.Submit(ctx, station, working, origin(s, t, randomIP()), now.Add(time.Duration(i)*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	if sum, _ := summaryOf(t, pool, station); sum != status.LikelyWorking {
		t.Errorf("two devices said it worked: %s", sum)
	}
}

func TestDeviceLimit(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.Limits{
		Device:  []reports.Limit{{Per: time.Hour, Max: 2}},
		Network: []reports.Limit{{Per: time.Hour, Max: 100}},
		Station: reports.Limit{Per: time.Hour, Max: 100},
	})
	o := origin(s, t, randomIP())
	for i := range 2 {
		if err := s.Submit(ctx, newStation(t, pool), working, o, now.Add(time.Duration(i)*10*time.Minute)); err != nil {
			t.Fatal(err)
		}
	}
	err := s.Submit(ctx, newStation(t, pool), working, o, now.Add(30*time.Minute))
	var limited *reports.RateLimited
	if !errors.As(err, &limited) {
		t.Fatalf("third report in an hour: %v, want RateLimited", err)
	}
	// The first report leaves the hour 30 minutes later.
	if limited.RetryAfter != 30*time.Minute {
		t.Errorf("retry after %s, want 30m", limited.RetryAfter)
	}
	if err := s.Submit(ctx, newStation(t, pool), working, o, now.Add(61*time.Minute)); err != nil {
		t.Errorf("after the hour: %v", err)
	}
}

func TestNetworkLimit(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.Limits{
		Device:  []reports.Limit{{Per: time.Hour, Max: 100}},
		Network: []reports.Limit{{Per: time.Hour, Max: 2}},
		Station: reports.Limit{Per: time.Hour, Max: 100},
	})
	ip := randomIP()
	station := newStation(t, pool)
	for range 2 {
		if err := s.Submit(ctx, station, working, origin(s, t, ip), now); err != nil {
			t.Fatal(err)
		}
	}
	var limited *reports.RateLimited
	if err := s.Submit(ctx, station, working, origin(s, t, ip), now); !errors.As(err, &limited) {
		t.Fatalf("third device on one network: %v, want RateLimited", err)
	}
	if err := s.Submit(ctx, station, working, origin(s, t, randomIP()), now); err != nil {
		t.Errorf("another network: %v", err)
	}
}

func TestSameStationLimit(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.DefaultLimits)
	station := newStation(t, pool)
	o := origin(s, t, randomIP())
	var err error
	for i := range reports.DefaultLimits.Station.Max + 1 {
		if err = s.Submit(ctx, station, working, o, now.Add(time.Duration(i)*time.Minute)); err != nil {
			break
		}
	}
	var limited *reports.RateLimited
	if !errors.As(err, &limited) {
		t.Errorf("flipping one station's report over and over: %v, want RateLimited", err)
	}
}

func TestWithdraw(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.DefaultLimits)
	station := newStation(t, pool)
	o := origin(s, t, randomIP())

	if err := s.Withdraw(ctx, station, o, now); !errors.Is(err, reports.ErrNothingToWithdraw) {
		t.Errorf("withdraw with no report: %v", err)
	}
	if err := s.Submit(ctx, station, working, o, now.Add(-3*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.Submit(ctx, station, reports.Report{Outcome: status.Broken}, o, now.Add(-10*time.Minute)); err != nil {
		t.Fatal(err)
	}
	if err := s.Withdraw(ctx, station, o, now); err != nil {
		t.Fatal(err)
	}
	if got := reportSignals(t, pool, station); len(got) != 1 || got[0].status != status.Working {
		t.Errorf("after undoing a mistaken report: %+v, want the earlier one back", got)
	}
	if _, last := summaryOf(t, pool, station); last != status.Working {
		t.Errorf("status not recomputed: last known %s", last)
	}
	// Only a report from the last hour can be taken back.
	if err := s.Withdraw(ctx, station, o, now); !errors.Is(err, reports.ErrNothingToWithdraw) {
		t.Errorf("withdraw a three-hour-old report: %v", err)
	}
	if err := s.Withdraw(ctx, station, origin(s, t, randomIP()), now); !errors.Is(err, reports.ErrNothingToWithdraw) {
		t.Errorf("withdraw someone else's report: %v", err)
	}
}

func TestPurgeForgetsNetworks(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	s := reports.New(pool, secret, reports.DefaultLimits)
	station := newStation(t, pool)
	if err := s.Submit(ctx, station, working, origin(s, t, randomIP()), now.Add(-3*24*time.Hour)); err != nil {
		t.Fatal(err)
	}
	if err := s.Submit(ctx, station, working, origin(s, t, randomIP()), now.Add(-time.Hour)); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Purge(ctx, now); err != nil {
		t.Fatal(err)
	}
	var kept, cleared int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FILTER (WHERE network IS NOT NULL), count(*) FILTER (WHERE network IS NULL)
		FROM reports WHERE station_id = $1`, station).Scan(&kept, &cleared); err != nil {
		t.Fatal(err)
	}
	if kept != 1 || cleared != 1 {
		t.Errorf("networks kept %d, cleared %d; want the recent one kept", kept, cleared)
	}
}

func TestOrigin(t *testing.T) {
	s := reports.New(nil, secret, reports.DefaultLimits)
	a := s.Origin("device-one-0123456789", "2001:db8:1:2:aaaa::1")
	b := s.Origin("device-one-0123456789", "2001:db8:1:2:bbbb::9")
	if string(a.Device) != string(b.Device) {
		t.Error("one device hashed two ways")
	}
	if string(a.Network) != string(b.Network) {
		t.Error("two addresses in one IPv6 /64 are different networks")
	}
	if c := s.Origin("device-one-0123456789", "2001:db8:1:3::1"); string(c.Network) == string(a.Network) {
		t.Error("different /64s share a network")
	}
	other := reports.New(nil, []byte("another secret"), reports.DefaultLimits)
	if string(other.Origin("device-one-0123456789", "").Device) == string(a.Device) {
		t.Error("the hash does not depend on the secret")
	}
}
