package httpapi

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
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

	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/vehicles", nil))
	if cc := rec.Header().Get("Cache-Control"); cc != "public, max-age=3600" {
		t.Errorf("Cache-Control %q", cc)
	}
}
