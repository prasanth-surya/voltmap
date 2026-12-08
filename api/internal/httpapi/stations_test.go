package httpapi

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/rs/zerolog"

	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/store"
	"github.com/prasanth-surya/voltmap/api/internal/testdb"
)

// Stations for these tests sit in Lakshadweep, away from other packages'.
const lakshadweep = "72.5,10.4,72.8,10.7"

func newTestServer(t *testing.T) (http.Handler, map[string]string) {
	t.Helper()
	return newTestServerWith(t, reports.DefaultLimits)
}

func newTestServerWith(t *testing.T, limits reports.Limits) (http.Handler, map[string]string) {
	t.Helper()
	pool := testdb.Open(t)
	ctx := context.Background()
	slugs := map[string]string{}
	for _, s := range []struct {
		name     string
		lat, lon float64
		code     string
		kw       float64
	}{
		{"Kavaratti Jetty", 10.5626, 72.6369, "ccs2", 60},
		{"Kavaratti Hospital", 10.5700, 72.6400, "type2", 7.4},
	} {
		var b [3]byte
		_, _ = rand.Read(b[:])
		slug := "kavaratti-test-" + hex.EncodeToString(b[:])
		var id string
		if err := pool.QueryRow(ctx, `
			INSERT INTO stations (slug, name, name_norm, operator_id, city, lat, lon, access)
			VALUES ($1, $2, lower($2), (SELECT id FROM operators WHERE slug = 'tata_power'), 'Kavaratti', $3, $4, 'public')
			RETURNING id::text`, slug, s.name, s.lat, s.lon).Scan(&id); err != nil {
			t.Fatal(err)
		}
		if _, err := pool.Exec(ctx, `
			INSERT INTO connectors (station_id, type_code, power_kw, quantity, current, source)
			VALUES ($1, $2, $3, 1, 'dc', 'test')`, id, s.code, s.kw); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _, _ = pool.Exec(context.Background(), `DELETE FROM stations WHERE id = $1`, id) })
		slugs[s.name] = slug
	}
	rep := reports.New(pool, []byte("test secret, not for production use"), limits)
	return NewRouter(Deps{Log: zerolog.New(io.Discard), DB: pool, Store: store.New(pool), Reports: rep}), slugs
}

func get(t *testing.T, h http.Handler, url string, wantStatus int, body any) {
	t.Helper()
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, url, nil))
	if rec.Code != wantStatus {
		t.Fatalf("GET %s: status %d, want %d; body %s", url, rec.Code, wantStatus, rec.Body)
	}
	if ct := rec.Header().Get("Content-Type"); ct != "application/json" {
		t.Errorf("GET %s: Content-Type %q", url, ct)
	}
	if err := json.Unmarshal(rec.Body.Bytes(), body); err != nil {
		t.Fatalf("GET %s: %v", url, err)
	}
}

type errorBody struct {
	Error struct {
		Code      string            `json:"code"`
		Message   string            `json:"message"`
		Fields    map[string]string `json:"fields"`
		RequestID string            `json:"request_id"`
	} `json:"error"`
}

func TestListStations(t *testing.T) {
	h, _ := newTestServer(t)
	var body struct {
		Stations   []store.StationSummary `json:"stations"`
		NextCursor *string                `json:"next_cursor"`
	}
	get(t, h, "/v1/stations?bbox="+lakshadweep, http.StatusOK, &body)
	if len(body.Stations) != 2 || body.NextCursor != nil {
		t.Errorf("got %d stations, next %v", len(body.Stations), body.NextCursor)
	}

	get(t, h, "/v1/stations?bbox="+lakshadweep+"&types=ccs2&min_kw=50", http.StatusOK, &body)
	if len(body.Stations) != 1 || body.Stations[0].Name != "Kavaratti Jetty" {
		t.Errorf("filtered = %+v", body.Stations)
	}

	get(t, h, "/v1/stations?bbox="+lakshadweep+"&status=likely_working", http.StatusOK, &body)
	if len(body.Stations) != 0 {
		t.Errorf("status filter kept %d stations nobody has confirmed", len(body.Stations))
	}

	get(t, h, "/v1/stations?bbox="+lakshadweep+"&limit=1", http.StatusOK, &body)
	if len(body.Stations) != 1 || body.NextCursor == nil {
		t.Fatalf("first page: %d stations, next %v", len(body.Stations), body.NextCursor)
	}
	first := body.Stations[0].ID
	get(t, h, "/v1/stations?bbox="+lakshadweep+"&limit=1&cursor="+*body.NextCursor, http.StatusOK, &body)
	if len(body.Stations) != 1 || body.Stations[0].ID == first {
		t.Errorf("second page repeated the first")
	}
}

func TestListStationsValidation(t *testing.T) {
	h, _ := newTestServer(t)
	cases := []struct{ query, field string }{
		{"", "bbox"},
		{"bbox=1,2,3", "bbox"},
		{"bbox=72.8,10.4,72.5,10.7", "bbox"}, // min greater than max
		{"bbox=" + lakshadweep + "&types=ccs2,warp_drive", "types"},
		{"bbox=" + lakshadweep + "&min_kw=-5", "min_kw"},
		{"bbox=" + lakshadweep + "&access=everyone", "access"},
		{"bbox=" + lakshadweep + "&limit=100000", "limit"},
		{"bbox=" + lakshadweep + "&cursor=abc", "cursor"},
		{"bbox=" + lakshadweep + "&status=fine", "status"},
	}
	for _, c := range cases {
		var body errorBody
		get(t, h, "/v1/stations?"+c.query, http.StatusBadRequest, &body)
		if body.Error.Code != "validation" || body.Error.Fields[c.field] == "" || body.Error.RequestID == "" {
			t.Errorf("?%s: error = %+v, want a validation error on %s", c.query, body.Error, c.field)
		}
	}
}

func TestStationsNear(t *testing.T) {
	h, _ := newTestServer(t)
	var body struct {
		Stations []store.StationSummary `json:"stations"`
	}
	get(t, h, "/v1/stations/near?lat=10.5626&lon=72.6369&radius_km=5", http.StatusOK, &body)
	if len(body.Stations) != 2 || body.Stations[0].Name != "Kavaratti Jetty" || body.Stations[0].DistanceM == nil {
		t.Errorf("near = %+v", body.Stations)
	}

	var e errorBody
	get(t, h, "/v1/stations/near?lat=10.5&radius_km=500", http.StatusBadRequest, &e)
	for _, f := range []string{"lon", "radius_km"} {
		if e.Error.Fields[f] == "" {
			t.Errorf("no error for %s: %+v", f, e.Error.Fields)
		}
	}
}

func TestGetStation(t *testing.T) {
	h, slugs := newTestServer(t)
	var st store.Station
	get(t, h, "/v1/stations/"+slugs["Kavaratti Jetty"], http.StatusOK, &st)
	if st.Name != "Kavaratti Jetty" || len(st.Connectors) != 1 || st.Operator == nil || st.Operator.Slug != "tata_power" {
		t.Errorf("station = %+v", st)
	}

	var byID store.Station
	get(t, h, "/v1/stations/"+st.ID, http.StatusOK, &byID)
	if byID.Slug != st.Slug {
		t.Errorf("by id gave %q", byID.Slug)
	}

	var e errorBody
	get(t, h, "/v1/stations/nowhere-000000", http.StatusNotFound, &e)
	if e.Error.Code != "not_found" {
		t.Errorf("error = %+v", e.Error)
	}
}

func TestReferenceEndpoints(t *testing.T) {
	h, _ := newTestServer(t)
	var types struct {
		ConnectorTypes []store.ConnectorType `json:"connector_types"`
	}
	get(t, h, "/v1/connector-types", http.StatusOK, &types)
	if len(types.ConnectorTypes) != 10 {
		t.Errorf("%d connector types", len(types.ConnectorTypes))
	}
	var ops struct {
		Operators []store.Operator `json:"operators"`
	}
	get(t, h, "/v1/operators", http.StatusOK, &ops)
	if len(ops.Operators) == 0 {
		t.Error("no operators")
	}
}

func TestStationPointsEndpoint(t *testing.T) {
	h, _ := newTestServer(t)
	var body struct {
		Points [][]any `json:"points"`
	}
	get(t, h, "/v1/stations/points?bbox="+lakshadweep, http.StatusOK, &body)
	if len(body.Points) != 2 {
		t.Fatalf("%d points, want 2", len(body.Points))
	}
	p := body.Points[0]
	if len(p) != 5 {
		t.Fatalf("point %v, want [slug, lon, lat, state, fast]", p)
	}
	if _, ok := p[0].(string); !ok || p[3] != "n" { // never confirmed
		t.Errorf("point %v", p)
	}

	var e errorBody
	get(t, h, "/v1/stations/points?bbox="+lakshadweep+"&types=warp", http.StatusBadRequest, &e)
}

func TestSourcesEndpoint(t *testing.T) {
	h, _ := newTestServer(t)
	var body struct {
		Sources []store.SourceInfo `json:"sources"`
	}
	get(t, h, "/v1/sources", http.StatusOK, &body)
	if body.Sources == nil {
		t.Error("sources missing")
	}
}
