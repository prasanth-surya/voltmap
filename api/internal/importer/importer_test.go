package importer

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

type fakeSource struct {
	name     string
	stations []sources.RawStation
	err      error
}

func (f *fakeSource) Name() string { return f.name }

func (f *fakeSource) Fetch(context.Context, *time.Time) ([]sources.RawStation, error) {
	return append([]sources.RawStation(nil), f.stations...), f.err
}

// newSource gives each test its own source name so tests can share a
// database, and removes its rows afterwards.
func newSource(t *testing.T, pool *pgxpool.Pool, stations ...sources.RawStation) *fakeSource {
	t.Helper()
	var b [4]byte
	_, _ = rand.Read(b[:])
	name := "test-" + hex.EncodeToString(b[:])
	for i := range stations {
		stations[i].Source = name
	}
	t.Cleanup(func() {
		ctx := context.Background()
		_, _ = pool.Exec(ctx, `DELETE FROM source_records WHERE source = $1`, name)
		_, _ = pool.Exec(ctx, `DELETE FROM ingestion_runs WHERE source = $1`, name)
	})
	return &fakeSource{name: name, stations: stations}
}

func station(id, name string, lat, lon float64) sources.RawStation {
	return sources.RawStation{
		ExternalID: id,
		Name:       name,
		Lat:        lat,
		Lon:        lon,
		Access:     sources.AccessPublic,
		Active:     true,
		Raw:        []byte(`{"id":"` + id + `"}`),
	}
}

func TestContentHash(t *testing.T) {
	a := station("1", "Celectric EV Charging Station", 20.12765, 73.812294)
	b := a
	b.Raw = []byte(`{"id":"1","DateLastVerified":"2026-12-07"}`)
	if !bytes.Equal(ContentHash(a), ContentHash(b)) {
		t.Error("hash changed with the raw record only")
	}
	b.Name = "Celectric"
	if bytes.Equal(ContentHash(a), ContentHash(b)) {
		t.Error("hash did not change with the name")
	}
}

func TestRunWritesOnlyChanges(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	src := newSource(t, pool,
		station("1", "Celectric EV Charging Station", 20.12765, 73.812294),
		station("2", "Statiq Charging Point, Phoenix Mall", 18.562, 73.917),
		station("3", "Pin in the Gulf", 23.75, 53.32),
	)

	got, err := Run(ctx, pool, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := (Result{Seen: 3, New: 2, Skipped: 1}); got != want {
		t.Errorf("first run = %+v, want %+v", got, want)
	}

	var nameNorm string
	if err := pool.QueryRow(ctx,
		`SELECT name_norm FROM source_records WHERE source = $1 AND external_id = '1'`, src.name,
	).Scan(&nameNorm); err != nil {
		t.Fatal(err)
	}
	if nameNorm != "celectric" {
		t.Errorf("name_norm = %q", nameNorm)
	}

	// Pretend the canonicaliser has seen both rows.
	if _, err := pool.Exec(ctx, `UPDATE source_records SET processed_at = now() WHERE source = $1`, src.name); err != nil {
		t.Fatal(err)
	}

	got, err = Run(ctx, pool, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := (Result{Seen: 3, Skipped: 1}); got != want {
		t.Errorf("unchanged run = %+v, want %+v", got, want)
	}

	src.stations[1].Name = "Statiq Phoenix Marketcity"
	got, err = Run(ctx, pool, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	if want := (Result{Seen: 3, Changed: 1, Skipped: 1}); got != want {
		t.Errorf("run after a rename = %+v, want %+v", got, want)
	}

	rows, err := pool.Query(ctx,
		`SELECT external_id FROM source_records WHERE source = $1 AND processed_at IS NULL`, src.name)
	if err != nil {
		t.Fatal(err)
	}
	var pending []string
	for rows.Next() {
		var id string
		_ = rows.Scan(&id)
		pending = append(pending, id)
	}
	if len(pending) != 1 || pending[0] != "2" {
		t.Errorf("rows waiting for the canonicaliser = %v, want [2]", pending)
	}

	var runs, finished, changed int
	if err := pool.QueryRow(ctx, `
		SELECT count(*), count(finished_at), coalesce(sum(records_changed), 0)
		FROM ingestion_runs WHERE source = $1 AND error IS NULL`, src.name,
	).Scan(&runs, &finished, &changed); err != nil {
		t.Fatal(err)
	}
	if runs != 3 || finished != 3 || changed != 1 {
		t.Errorf("ingestion_runs: %d runs, %d finished, %d changed; want 3, 3, 1", runs, finished, changed)
	}
}

func TestRunRecordsFailure(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	src := newSource(t, pool)
	src.err = &sources.HTTPError{Status: http.StatusForbidden, URL: "https://example.test/poi/"}

	if _, err := Run(ctx, pool, src, nil); !errors.Is(err, src.err) {
		t.Fatalf("err = %v, want the fetch error", err)
	}

	var status int
	var msg string
	var finished bool
	if err := pool.QueryRow(ctx, `
		SELECT http_status, error, finished_at IS NOT NULL
		FROM ingestion_runs WHERE source = $1`, src.name,
	).Scan(&status, &msg, &finished); err != nil {
		t.Fatal(err)
	}
	if status != 403 || msg == "" || !finished {
		t.Errorf("run row: status %d, error %q, finished %v", status, msg, finished)
	}
}

func TestSince(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	src := newSource(t, pool, station("1", "Celectric", 20.12765, 73.812294))

	since, err := Since(ctx, pool, src.name)
	if err != nil || since != nil {
		t.Fatalf("Since with no runs = %v, %v; want nil", since, err)
	}

	src.err = errors.New("network down")
	_, _ = Run(ctx, pool, src, nil)
	if since, _ = Since(ctx, pool, src.name); since != nil {
		t.Errorf("Since counted a failed run: %v", since)
	}

	src.err = nil
	before := time.Now()
	if _, err := Run(ctx, pool, src, nil); err != nil {
		t.Fatal(err)
	}
	since, err = Since(ctx, pool, src.name)
	if err != nil || since == nil {
		t.Fatalf("Since after a good run = %v, %v", since, err)
	}
	if d := before.Sub(*since); d < overlap-time.Second || d > overlap+time.Second {
		t.Errorf("Since = %v, want about %v before the run started", since, overlap)
	}
}

func TestRunRemovesRecordsThatNoLongerPass(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	src := newSource(t, pool, station("1", "Meerut BPCL", 28.98, 77.70))
	if _, err := Run(ctx, pool, src, nil); err != nil {
		t.Fatal(err)
	}

	// A station built from that record, as the canonicaliser would make.
	var stationID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO stations (slug, name, name_norm, lat, lon) VALUES ($1, 'Meerut BPCL', 'meerut bpcl', 28.98, 77.70)
		RETURNING id::text`, "importer-test-"+src.name).Scan(&stationID); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM stations WHERE id = $1`, stationID) })
	if _, err := pool.Exec(ctx, `UPDATE source_records SET station_id = $2 WHERE source = $1`, src.name, stationID); err != nil {
		t.Fatal(err)
	}

	// The source now puts it in Tibet: the stored record and its station go.
	src.stations[0].Lat, src.stations[0].Lon = 30.0, 90.0
	got, err := Run(ctx, pool, src, nil)
	if err != nil {
		t.Fatal(err)
	}
	if got.Skipped != 1 || got.Removed != 1 {
		t.Errorf("result = %+v, want 1 skipped and 1 removed", got)
	}
	var records, stations int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM source_records WHERE source = $1`, src.name).Scan(&records)
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM stations WHERE id = $1`, stationID).Scan(&stations)
	if records != 0 || stations != 0 {
		t.Errorf("%d records and %d stations left, want none", records, stations)
	}
}
