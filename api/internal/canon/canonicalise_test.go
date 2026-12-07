package canon_test

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/importer"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

type fakeSource struct {
	name     string
	stations []sources.RawStation
}

func (f *fakeSource) Name() string { return f.name }

func (f *fakeSource) Fetch(context.Context, *time.Time) ([]sources.RawStation, error) {
	return f.stations, nil
}

// newSource returns a source with a unique name and removes everything it
// produced when the test ends.
func newSource(t *testing.T, pool *pgxpool.Pool) *fakeSource {
	t.Helper()
	var b [4]byte
	_, _ = rand.Read(b[:])
	src := &fakeSource{name: "test-" + hex.EncodeToString(b[:])}
	t.Cleanup(func() {
		ctx := context.Background()
		_, _ = pool.Exec(ctx, `
			DELETE FROM review_queue WHERE subject_id IN (
				SELECT id::text FROM source_records WHERE source = $1)`, src.name)
		_, _ = pool.Exec(ctx, `
			DELETE FROM stations WHERE id IN (
				SELECT station_id FROM source_records WHERE source = $1)`, src.name)
		_, _ = pool.Exec(ctx, `DELETE FROM source_records WHERE source = $1`, src.name)
		_, _ = pool.Exec(ctx, `DELETE FROM ingestion_runs WHERE source = $1`, src.name)
	})
	return src
}

func (f *fakeSource) add(id, name, operator string, lat, lon float64, codes ...string) {
	s := sources.RawStation{
		Source: f.name, ExternalID: id, Name: name, OperatorText: operator,
		City: "Pune", Lat: lat, Lon: lon, Access: sources.AccessPublic, Active: true,
	}
	for _, c := range codes {
		kw := 60.0
		s.Connectors = append(s.Connectors, sources.RawConnector{TypeCode: c, PowerKW: &kw, Quantity: 1, Current: "dc"})
	}
	f.stations = append(f.stations, s)
}

func importAndCanonicalise(t *testing.T, pool *pgxpool.Pool, srcs ...*fakeSource) canon.Result {
	t.Helper()
	ctx := context.Background()
	names := make([]string, len(srcs))
	for i, s := range srcs {
		if _, err := importer.Run(ctx, pool, s, nil); err != nil {
			t.Fatal(err)
		}
		names[i] = s.name
	}
	res, err := canon.Canonicalise(ctx, pool, names...)
	if err != nil {
		t.Fatal(err)
	}
	return res
}

type stationRow struct {
	name, slug, operator string
	sources, connectors  int
	quality              float64
}

func stationOf(t *testing.T, pool *pgxpool.Pool, source, externalID string) stationRow {
	t.Helper()
	var s stationRow
	err := pool.QueryRow(context.Background(), `
		SELECT s.name, s.slug, coalesce(o.slug, ''), s.source_count, s.quality,
		       (SELECT count(*) FROM connectors c WHERE c.station_id = s.id)
		FROM source_records r
		JOIN stations s ON s.id = r.station_id
		LEFT JOIN operators o ON o.id = s.operator_id
		WHERE r.source = $1 AND r.external_id = $2`, source, externalID,
	).Scan(&s.name, &s.slug, &s.operator, &s.sources, &s.quality, &s.connectors)
	if err != nil {
		t.Fatalf("station for %s/%s: %v", source, externalID, err)
	}
	return s
}

func TestCanonicaliseCreatesStations(t *testing.T) {
	pool := testdb.Open(t)
	a := newSource(t, pool)
	a.add("1", "Statiq Phoenix Mall", "Statiq", 18.5620, 73.9170, canon.CCS2, canon.Type2)
	a.add("2", "Zeon Charging Hinjewadi", "Zeon Charging", 18.5913, 73.7389, canon.CCS2)

	res := importAndCanonicalise(t, pool, a)
	if res.Processed != 2 || res.Created != 2 {
		t.Errorf("result = %+v, want 2 processed, 2 created", res)
	}
	s := stationOf(t, pool, a.name, "1")
	if s.name != "Statiq Phoenix Mall" || s.operator != "statiq" || s.connectors != 2 || s.sources != 1 {
		t.Errorf("station = %+v", s)
	}
	if len(s.slug) < len("pune-statiq-x") || s.slug[:len("pune-statiq")] != "pune-statiq" {
		t.Errorf("slug = %q", s.slug)
	}

	if again := importAndCanonicalise(t, pool, a); again.Processed != 0 {
		t.Errorf("second run processed %d records, want 0", again.Processed)
	}
}

func TestCanonicaliseMatchesAcrossSources(t *testing.T) {
	pool := testdb.Open(t)
	a, b := newSource(t, pool), newSource(t, pool)
	a.add("1", "Statiq Koregaon Park", "Statiq", 18.5362, 73.8940, canon.CCS2)
	b.add("x", "Statiq Koregaon Park", "Statiq", 18.5363, 73.8941, canon.CCS2, canon.Type2) // about 15 m away

	importAndCanonicalise(t, pool, a)
	res := importAndCanonicalise(t, pool, b)
	if res.Matched != 1 || res.Created != 0 {
		t.Errorf("result = %+v, want 1 matched", res)
	}
	sa, sb := stationOf(t, pool, a.name, "1"), stationOf(t, pool, b.name, "x")
	if sa.slug != sb.slug {
		t.Fatalf("records went to different stations: %s and %s", sa.slug, sb.slug)
	}
	if sa.sources != 2 || sa.connectors != 2 {
		t.Errorf("merged station = %+v, want 2 sources and 2 connectors", sa)
	}
}

func TestCanonicaliseKeepsSameSourceApart(t *testing.T) {
	pool := testdb.Open(t)
	a := newSource(t, pool)
	a.add("1", "Tata Power Aundh", "Tata Power", 18.5590, 73.8070, canon.CCS2)
	a.add("2", "Tata Power Aundh", "Tata Power", 18.5590, 73.8071, canon.CCS2) // 10 m away

	res := importAndCanonicalise(t, pool, a)
	if res.Created != 2 {
		t.Errorf("result = %+v, want 2 created", res)
	}
}

func TestCanonicaliseUpdatesChangedRecords(t *testing.T) {
	pool := testdb.Open(t)
	a := newSource(t, pool)
	a.add("1", "Statiq Baner", "Statiq", 18.5642, 73.7769, canon.CCS2)
	importAndCanonicalise(t, pool, a)
	before := stationOf(t, pool, a.name, "1")

	a.stations[0].Name = "Statiq Baner Road"
	res := importAndCanonicalise(t, pool, a)
	if res.Updated != 1 || res.Created != 0 {
		t.Errorf("result = %+v, want 1 updated", res)
	}
	after := stationOf(t, pool, a.name, "1")
	if after.name != "Statiq Baner Road" {
		t.Errorf("name = %q, want the new one", after.name)
	}
	if after.slug != before.slug {
		t.Errorf("slug changed from %q to %q; links would break", before.slug, after.slug)
	}
}

func TestCanonicaliseSendsUncertainCasesToReview(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	a, b := newSource(t, pool), newSource(t, pool)
	a.add("near", "Phoenix Marketcity", "Statiq", 18.5000, 73.8000, canon.CCS2)
	a.add("apart", "Westend Mall", "", 18.6000, 73.8000, canon.CCS2)
	// 30 m away, same operator, unrelated name: matched but flagged.
	b.add("near", "Viman Nagar Parking", "Statiq", 18.50027, 73.8000, canon.CCS2)
	// 60 m away, operators unknown, unrelated name: kept apart but flagged.
	b.add("apart", "Aundh Tower", "", 18.60054, 73.8000, canon.CCS2)

	importAndCanonicalise(t, pool, a)
	res := importAndCanonicalise(t, pool, b)
	if res.Matched != 1 || res.Created != 1 || res.Review != 2 {
		t.Errorf("result = %+v, want 1 matched, 1 created, 2 for review", res)
	}

	var open int
	if err := pool.QueryRow(ctx, `
		SELECT count(*) FROM review_queue
		WHERE kind = 'match_uncertain' AND status = 'open' AND subject_id IN (
			SELECT id::text FROM source_records WHERE source = $1)`, b.name,
	).Scan(&open); err != nil {
		t.Fatal(err)
	}
	if open != 2 {
		t.Errorf("%d open review items, want 2", open)
	}
}

func TestCanonicaliseSyncsConnectors(t *testing.T) {
	pool := testdb.Open(t)
	a := newSource(t, pool)
	a.add("1", "Statiq Kharadi", "Statiq", 18.5515, 73.9348, canon.CCS2)
	a.stations[0].Connectors = append(a.stations[0].Connectors,
		sources.RawConnector{TypeCode: canon.Type2, Quantity: 2, Current: "ac"}) // power unknown
	importAndCanonicalise(t, pool, a)
	if s := stationOf(t, pool, a.name, "1"); s.connectors != 2 {
		t.Fatalf("%d connectors, want 2", s.connectors)
	}

	// Same connectors again with a new count, then one dropped.
	a.stations[0].Connectors[1].Quantity = 3
	a.stations[0].Name = "Statiq Kharadi IT Park"
	importAndCanonicalise(t, pool, a)
	var qty int
	if err := pool.QueryRow(context.Background(), `
		SELECT c.quantity FROM connectors c JOIN source_records r ON r.station_id = c.station_id
		WHERE r.source = $1 AND c.type_code = 'type2' AND c.power_kw IS NULL`, a.name,
	).Scan(&qty); err != nil || qty != 3 {
		t.Errorf("type2 quantity = %d (%v), want 3", qty, err)
	}

	a.stations[0].Connectors = a.stations[0].Connectors[:1]
	importAndCanonicalise(t, pool, a)
	if s := stationOf(t, pool, a.name, "1"); s.connectors != 1 {
		t.Errorf("%d connectors after the source dropped one, want 1", s.connectors)
	}
}

func TestUnprocessedWithoutFilterSeesEverySource(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	a := newSource(t, pool)
	a.add("1", "Statiq Wakad", "Statiq", 18.5987, 73.7629, canon.CCS2)
	if _, err := importer.Run(ctx, pool, a, nil); err != nil {
		t.Fatal(err)
	}
	recs, err := canon.Unprocessed(ctx, pool, nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(recs) == 0 {
		t.Error("no records returned without a source filter")
	}
}

// BEE names the site's owner (a fuel retailer, a power utility) where OCM
// names the charging network on the forecourt; that is no conflict.
func TestCanonicaliseMatchesHostAndNetwork(t *testing.T) {
	pool := testdb.Open(t)
	a, b := newSource(t, pool), newSource(t, pool)
	a.add("1", "Sri Venkateshwara Auto Fuels", "Statiq", 18.5204, 73.8567, canon.CCS2)
	b.add("x", "", "BPCL", 18.52043, 73.8567, canon.CCS2) // about 3 m away

	importAndCanonicalise(t, pool, a)
	if res := importAndCanonicalise(t, pool, b); res.Matched != 1 {
		t.Errorf("result = %+v, want the BPCL listing matched to the Statiq station", res)
	}
	if s := stationOf(t, pool, b.name, "x"); s.operator != "statiq" {
		t.Errorf("operator = %q, want the network, statiq", s.operator)
	}
}

func TestCanonicaliseStoresEvidenceAsSignals(t *testing.T) {
	pool := testdb.Open(t)
	ctx := context.Background()
	a, b := newSource(t, pool), newSource(t, pool)
	t1 := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	t0 := time.Date(2025, 10, 26, 0, 0, 0, 0, time.UTC)
	a.add("1", "Statiq Viman Nagar", "Statiq", 18.5679, 73.9143, canon.CCS2)
	a.stations[0].Evidence = []sources.Evidence{{Kind: "verified", Status: "working", ObservedAt: t1}}
	b.add("x", "", "Statiq", 18.56792, 73.9143, canon.CCS2)
	b.stations[0].Evidence = []sources.Evidence{{Kind: "listing", Status: "working", ObservedAt: t0}}

	importAndCanonicalise(t, pool, a)
	importAndCanonicalise(t, pool, b)

	signals := func() map[string]string {
		rows, err := pool.Query(ctx, `
			SELECT g.source, g.kind || ':' || g.status FROM status_signals g
			JOIN source_records r ON r.station_id = g.station_id
			WHERE r.source = $1 AND r.external_id = '1'`, a.name)
		if err != nil {
			t.Fatal(err)
		}
		out := map[string]string{}
		for rows.Next() {
			var src, ks string
			_ = rows.Scan(&src, &ks)
			out[src] = ks
		}
		return out
	}
	if got := signals(); got[a.name] != "verified:working" || got[b.name] != "listing:working" || len(got) != 2 {
		t.Fatalf("signals = %v", got)
	}

	// The first source changes its mind: its old signal is replaced.
	a.stations[0].Evidence = []sources.Evidence{{Kind: "verified", Status: "broken", ObservedAt: t1.Add(24 * time.Hour)}}
	importAndCanonicalise(t, pool, a)
	if got := signals(); got[a.name] != "verified:broken" || len(got) != 2 {
		t.Errorf("signals after the change = %v", got)
	}
}
