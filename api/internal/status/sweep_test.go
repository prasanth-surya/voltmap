package status_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/status"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

func newStation(t *testing.T, pool *pgxpool.Pool) string {
	t.Helper()
	var b [3]byte
	_, _ = rand.Read(b[:])
	var id string
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO stations (slug, name, name_norm, lat, lon)
		VALUES ($1, 'Sweep test', 'sweep test', 10.0, 76.0) RETURNING id::text`,
		"sweep-test-"+hex.EncodeToString(b[:])).Scan(&id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM stations WHERE id = $1`, id) })
	return id
}

func addSignal(t *testing.T, pool *pgxpool.Pool, station, kind, st string, at time.Time) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `
		INSERT INTO status_signals (station_id, kind, status, source, observed_at)
		VALUES ($1, $2, $3, 'test', $4)`, station, kind, st, at); err != nil {
		t.Fatal(err)
	}
}

type row struct {
	summary, lastKnown string
	version            int64
}

func statusOf(t *testing.T, pool *pgxpool.Pool, station string) row {
	t.Helper()
	var r row
	if err := pool.QueryRow(context.Background(), `
		SELECT summary, coalesce(last_known, ''), version FROM station_status WHERE station_id = $1`, station,
	).Scan(&r.summary, &r.lastKnown, &r.version); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestSweep(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	quiet, active := newStation(t, pool), newStation(t, pool)
	addSignal(t, pool, active, status.KindVerified, status.Working, now.Add(-10*24*time.Hour))

	res, err := status.Sweep(ctx, pool, now, quiet, active)
	if err != nil {
		t.Fatal(err)
	}
	if res.Stations != 2 || res.Changed != 2 {
		t.Errorf("first sweep = %+v, want 2 stations, both new", res)
	}
	if r := statusOf(t, pool, quiet); r.summary != status.Unknown || r.lastKnown != "" {
		t.Errorf("station without evidence = %+v", r)
	}
	first := statusOf(t, pool, active)
	if first.summary != status.LikelyWorking {
		t.Errorf("verified 10 days ago = %+v", first)
	}

	res, err = status.Sweep(ctx, pool, now, quiet, active)
	if err != nil {
		t.Fatal(err)
	}
	if res.Changed != 0 || statusOf(t, pool, active).version != first.version {
		t.Errorf("a sweep with nothing new changed %d stations", res.Changed)
	}

	addSignal(t, pool, active, status.KindCheckin, status.Broken, now.Add(-24*time.Hour))
	addSignal(t, pool, active, status.KindCheckin, status.Broken, now.Add(-12*time.Hour))
	if _, err := status.Sweep(ctx, pool, now, active); err != nil {
		t.Fatal(err)
	}
	if r := statusOf(t, pool, active); r.summary != status.LikelyBroken || r.version == first.version {
		t.Errorf("after two failed charges = %+v, want likely_broken with a new version", r)
	}
}

func TestSweepRecordsLastConfirmation(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	now := time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)
	confirmed := now.Add(-200 * 24 * time.Hour)
	station := newStation(t, pool)
	addSignal(t, pool, station, status.KindVerified, status.Working, confirmed)
	addSignal(t, pool, station, status.KindListing, status.Working, now.Add(-24*time.Hour))

	if _, err := status.Sweep(ctx, pool, now, station); err != nil {
		t.Fatal(err)
	}
	var got *time.Time
	if err := pool.QueryRow(ctx, `SELECT last_confirmed_at FROM station_status WHERE station_id = $1`, station).Scan(&got); err != nil {
		t.Fatal(err)
	}
	if got == nil || !got.Equal(confirmed) {
		t.Errorf("last confirmed %v, want %v", got, confirmed)
	}
}
