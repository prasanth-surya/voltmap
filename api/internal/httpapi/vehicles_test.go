package httpapi

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"testing/fstest"

	"github.com/rs/zerolog"

	"github.com/prasanth-surya/voltmap/api/internal/vehicles"
)

func TestVehicles(t *testing.T) {
	raw, err := os.ReadFile("../vehicles/testdata/good.json")
	if err != nil {
		t.Fatal(err)
	}
	list, err := vehicles.Load(fstest.MapFS{"v.json": {Data: raw}}, "v.json")
	if err != nil {
		t.Fatal(err)
	}
	h := NewRouter(Deps{Log: zerolog.New(io.Discard), DB: fakeDB{}, Vehicles: list})

	var body struct {
		Checked  string `json:"checked"`
		Vehicles []struct {
			ID    string   `json:"id"`
			Plugs []string `json:"plugs"`
		} `json:"vehicles"`
	}
	get(t, h, "/v1/vehicles", http.StatusOK, &body)
	if body.Checked != "2026-12-07" || len(body.Vehicles) != 3 || len(body.Vehicles[0].Plugs) == 0 {
		t.Errorf("body %+v", body)
	}

	// Browsers keep the list but check it each time, so a change to the
	// list shows at once and an unchanged one costs a 304.
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/vehicles", nil))
	etag := rec.Header().Get("ETag")
	if cc := rec.Header().Get("Cache-Control"); cc != "public, no-cache" || etag == "" {
		t.Fatalf("Cache-Control %q, ETag %q", cc, etag)
	}
	req := httptest.NewRequest(http.MethodGet, "/v1/vehicles", nil)
	req.Header.Set("If-None-Match", etag)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified || rec.Body.Len() != 0 {
		t.Errorf("unchanged list: status %d, %d bytes", rec.Code, rec.Body.Len())
	}

	// A different list has a different tag.
	other, err := vehicles.Load(fstest.MapFS{"v.json": {Data: []byte(strings.Replace(string(raw), `"checked": "2026-12-07"`, `"checked": "2026-12-08"`, 1))}}, "v.json")
	if err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	NewRouter(Deps{Log: zerolog.New(io.Discard), DB: fakeDB{}, Vehicles: other}).ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/vehicles", nil))
	if rec.Header().Get("ETag") == etag {
		t.Error("a changed list kept the same ETag")
	}
}
