package store_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/store"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

// Test stations sit in the Andamans, away from other packages' test rows.
var andamans = store.BBox{MinLon: 92.6, MinLat: 11.5, MaxLon: 92.8, MaxLat: 11.8}

type conn struct {
	code string
	kw   float64 // 0 means unknown
	qty  int
}

type fixture struct {
	name     string
	operator string // operator slug, or "" for none
	text     string // operator text when there is no slug
	lat, lon float64
	active   bool
	conns    []conn
}

func insertStations(t *testing.T, pool *pgxpool.Pool, fs ...fixture) map[string]string {
	t.Helper()
	ctx := context.Background()
	ids := map[string]string{}
	for _, f := range fs {
		var b [3]byte
		_, _ = rand.Read(b[:])
		var id string
		err := pool.QueryRow(ctx, `
			INSERT INTO stations (slug, name, name_norm, operator_id, operator_text, city, lat, lon, access, is_active, quality, last_source_update)
			VALUES ($1, $2, lower($2), (SELECT id FROM operators WHERE slug = $3), nullif($4, ''),
			        'Port Blair', $5, $6, 'public', $7, 0.7, '2026-12-01T09:30:00Z')
			RETURNING id::text`,
			"port-blair-test-"+hex.EncodeToString(b[:]), f.name, f.operator, f.text, f.lat, f.lon, f.active,
		).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		for _, c := range f.conns {
			var kw *float64
			if c.kw > 0 {
				kw = &c.kw
			}
			if _, err := pool.Exec(ctx, `
				INSERT INTO connectors (station_id, type_code, power_kw, quantity, current, source)
				VALUES ($1, $2, $3, $4, 'dc', 'test')`, id, c.code, kw, c.qty); err != nil {
				t.Fatal(err)
			}
		}
		ids[f.name] = id
	}
	t.Cleanup(func() {
		for _, id := range ids {
			_, _ = pool.Exec(context.Background(), `DELETE FROM stations WHERE id = $1`, id)
		}
	})
	return ids
}

func seedAndamans(t *testing.T, pool *pgxpool.Pool) map[string]string {
	return insertStations(t, pool,
		fixture{name: "Aberdeen Bazaar", operator: "tata_power", lat: 11.6670, lon: 92.7360, active: true,
			conns: []conn{{"ccs2", 60, 2}, {"type2", 7.4, 1}}},
		fixture{name: "Haddo Jetty", text: "Island Hotel", lat: 11.6800, lon: 92.7200, active: true,
			conns: []conn{{"bharat_ac001", 3.3, 3}}},
		fixture{name: "Junglighat", operator: "statiq", lat: 11.6550, lon: 92.7350, active: true,
			conns: []conn{{"ccs2", 0, 1}}},
		fixture{name: "Old Airport Road", operator: "statiq", lat: 11.6400, lon: 92.7300, active: false,
			conns: []conn{{"ccs2", 30, 1}}},
	)
}

func names(ss []store.StationSummary) map[string]bool {
	out := map[string]bool{}
	for _, s := range ss {
		out[s.Name] = true
	}
	return out
}

func TestStationsInBox(t *testing.T) {
	pool := testdb.Open(t)
	seedAndamans(t, pool)
	st := store.New(pool)
	ctx := context.Background()

	cases := []struct {
		name   string
		filter store.StationFilter
		want   []string
	}{
		{"active only by default", store.StationFilter{}, []string{"Aberdeen Bazaar", "Haddo Jetty", "Junglighat"}},
		{"with inactive", store.StationFilter{IncludeInactive: true}, []string{"Aberdeen Bazaar", "Haddo Jetty", "Junglighat", "Old Airport Road"}},
		{"by type", store.StationFilter{Types: []string{"bharat_ac001", "type2"}}, []string{"Aberdeen Bazaar", "Haddo Jetty"}},
		{"by power, unknown power excluded", store.StationFilter{MinKW: 50}, []string{"Aberdeen Bazaar"}},
		{"type and power on the same connector", store.StationFilter{Types: []string{"type2"}, MinKW: 50}, nil},
		{"by operator", store.StationFilter{Operator: "statiq"}, []string{"Junglighat"}},
	}
	for _, c := range cases {
		c.filter.BBox = andamans
		got, _, err := st.Stations(ctx, c.filter)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		if gn := names(got); len(gn) != len(c.want) {
			t.Errorf("%s: got %v, want %v", c.name, gn, c.want)
		} else {
			for _, w := range c.want {
				if !gn[w] {
					t.Errorf("%s: missing %s in %v", c.name, w, gn)
				}
			}
		}
	}
}

func TestStationSummaryFields(t *testing.T) {
	pool := testdb.Open(t)
	seedAndamans(t, pool)
	got, _, err := store.New(pool).Stations(context.Background(), store.StationFilter{BBox: andamans})
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]store.StationSummary{}
	for _, s := range got {
		by[s.Name] = s
	}
	a := by["Aberdeen Bazaar"]
	if a.Operator == nil || a.Operator.Slug != "tata_power" || a.Operator.Name == "" {
		t.Errorf("operator = %+v", a.Operator)
	}
	if a.MaxKW == nil || *a.MaxKW != 60 || len(a.Types) != 2 || a.Types[0] != "ccs2" {
		t.Errorf("max_kw %v, types %v; want 60 and ccs2 first", a.MaxKW, a.Types)
	}
	if h := by["Haddo Jetty"]; h.Operator == nil || h.Operator.Slug != "" || h.Operator.Name != "Island Hotel" {
		t.Errorf("free-text operator = %+v", h.Operator)
	}
	if j := by["Junglighat"]; j.MaxKW != nil {
		t.Errorf("max_kw = %v for a connector of unknown power", *j.MaxKW)
	}
}

func TestStationsPaging(t *testing.T) {
	pool := testdb.Open(t)
	seedAndamans(t, pool)
	st := store.New(pool)
	ctx := context.Background()

	seen := map[string]bool{}
	cursor := ""
	for page := 0; page < 5; page++ {
		got, next, err := st.Stations(ctx, store.StationFilter{BBox: andamans, Limit: 2, Cursor: cursor})
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range got {
			if seen[s.ID] {
				t.Fatalf("station %s on two pages", s.Name)
			}
			seen[s.ID] = true
		}
		if next == "" {
			break
		}
		cursor = next
	}
	if len(seen) != 3 {
		t.Errorf("paged through %d stations, want 3", len(seen))
	}
}

func TestStationsNear(t *testing.T) {
	pool := testdb.Open(t)
	seedAndamans(t, pool)
	got, err := store.New(pool).StationsNear(context.Background(), store.NearFilter{
		Lat: 11.6670, Lon: 92.7360, RadiusM: 2000, Limit: 10,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Name != "Aberdeen Bazaar" || got[1].Name != "Junglighat" {
		t.Fatalf("got %v, want Aberdeen Bazaar then Junglighat", names(got))
	}
	if got[0].DistanceM == nil || *got[0].DistanceM > 1 || *got[1].DistanceM < 1000 {
		t.Errorf("distances %v, %v", *got[0].DistanceM, *got[1].DistanceM)
	}
}

func TestStationDetail(t *testing.T) {
	pool := testdb.Open(t)
	ids := seedAndamans(t, pool)
	st := store.New(pool)
	ctx := context.Background()

	byID, err := st.Station(ctx, ids["Aberdeen Bazaar"])
	if err != nil {
		t.Fatal(err)
	}
	if byID.Name != "Aberdeen Bazaar" || len(byID.Connectors) != 2 || byID.Connectors[0].Type != "ccs2" {
		t.Errorf("station = %+v", byID)
	}
	if byID.SourceUpdatedAt == nil || byID.SourceUpdatedAt.UTC().Format("2006-01-02") != "2026-12-01" {
		t.Errorf("SourceUpdatedAt = %v, want 2026-12-01", byID.SourceUpdatedAt)
	}
	bySlug, err := st.Station(ctx, byID.Slug)
	if err != nil || bySlug.ID != byID.ID {
		t.Errorf("lookup by slug = %v, %v", bySlug.ID, err)
	}
	if _, err := st.Station(ctx, "no-such-station"); err != store.ErrNotFound {
		t.Errorf("missing station: err = %v, want ErrNotFound", err)
	}
}

func TestReferenceLists(t *testing.T) {
	pool := testdb.Open(t)
	st := store.New(pool)
	ctx := context.Background()

	types, err := st.ConnectorTypes(ctx)
	if err != nil || len(types) != 10 || types[0].Code != "ccs2" {
		t.Errorf("connector types = %v, %v", types, err)
	}
	ops, err := st.Operators(ctx)
	if err != nil || len(ops) == 0 {
		t.Fatalf("operators = %v, %v", ops, err)
	}
}

func TestStationStatusAndEvidence(t *testing.T) {
	pool := testdb.Open(t)
	ids := seedAndamans(t, pool)
	ctx := context.Background()
	st := store.New(pool)

	verified := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	listed := time.Date(2025, 10, 26, 0, 0, 0, 0, time.UTC)
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO station_status (station_id, summary, confidence, last_known, last_signal_at, last_source, signal_count)
		  VALUES ($1, 'likely_working', 0.9, 'working', $2, 'ocm', 2)`, []any{ids["Aberdeen Bazaar"], verified}},
		{`INSERT INTO station_status (station_id, summary, last_known, last_signal_at, last_source, signal_count)
		  VALUES ($1, 'unknown', 'working', $2, 'bee', 1)`, []any{ids["Haddo Jetty"], listed}},
		{`INSERT INTO status_signals (station_id, kind, status, source, observed_at) VALUES ($1, 'listing', 'working', 'bee', $2)`,
			[]any{ids["Aberdeen Bazaar"], listed}},
		{`INSERT INTO status_signals (station_id, kind, status, source, note, observed_at) VALUES ($1, 'verified', 'working', 'ocm', 'Checked', $2)`,
			[]any{ids["Aberdeen Bazaar"], verified}},
	} {
		if _, err := pool.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatal(err)
		}
	}

	all, _, err := st.Stations(ctx, store.StationFilter{BBox: andamans})
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]store.StationSummary{}
	for _, s := range all {
		by[s.Name] = s
	}
	if a := by["Aberdeen Bazaar"]; a.Status != "likely_working" || a.LastKnown == nil || *a.LastKnown != "working" {
		t.Errorf("Aberdeen Bazaar status %q last known %v", a.Status, a.LastKnown)
	}
	if h := by["Haddo Jetty"]; h.Status != "unknown" || h.LastKnown == nil || *h.LastKnown != "working" {
		t.Errorf("Haddo Jetty status %q last known %v", h.Status, h.LastKnown)
	}
	if j := by["Junglighat"]; j.Status != "unknown" || j.LastKnown != nil {
		t.Errorf("a station never swept should read unknown, got %q %v", j.Status, j.LastKnown)
	}

	working, _, err := st.Stations(ctx, store.StationFilter{BBox: andamans, Status: "likely_working"})
	if err != nil || len(working) != 1 || working[0].Name != "Aberdeen Bazaar" {
		t.Errorf("working filter = %v, %v", names(working), err)
	}

	d, err := st.Station(ctx, ids["Aberdeen Bazaar"])
	if err != nil {
		t.Fatal(err)
	}
	if d.Status.Summary != "likely_working" || d.Status.Confidence < 0.89 || d.Status.LastSource == nil || *d.Status.LastSource != "ocm" {
		t.Errorf("detail status = %+v", d.Status)
	}
	if len(d.Evidence) != 2 || d.Evidence[0].Source != "ocm" || d.Evidence[0].Note != "Checked" || d.Evidence[1].Kind != "listing" {
		t.Errorf("evidence = %+v, want OCM's check first", d.Evidence)
	}
}
