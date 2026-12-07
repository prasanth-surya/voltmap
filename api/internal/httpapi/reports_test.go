package httpapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

const testDevice = "a1b2c3d4e5f6a7b8c9d0"

func send(t *testing.T, h http.Handler, method, url, device, contentType, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, url, strings.NewReader(body))
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	if device != "" {
		req.Header.Set("Device-Id", device)
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestReportCreate(t *testing.T) {
	h, slugs := newTestServer(t)
	url := "/v1/stations/" + slugs["Kavaratti Jetty"] + "/reports"

	rec := send(t, h, http.MethodPost, url, testDevice, "application/json", `{"outcome":"broken","problem":"payment"}`)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status %d: %s", rec.Code, rec.Body)
	}
	var st store.Station
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if len(st.Evidence) != 1 {
		t.Fatalf("evidence %+v, want the report", st.Evidence)
	}
	e := st.Evidence[0]
	if e.Source != "driver" || e.Kind != "report" || e.Status != "broken" || e.Note != "payment" {
		t.Errorf("evidence %+v", e)
	}
	if st.Status.LastKnown == nil || *st.Status.LastKnown != "broken" || st.Status.Summary != "unknown" {
		t.Errorf("status %+v, want one report to stay unknown with last known broken", st.Status)
	}
}

func TestReportValidation(t *testing.T) {
	h, slugs := newTestServer(t)
	url := "/v1/stations/" + slugs["Kavaratti Jetty"] + "/reports"
	cases := []struct {
		name, device, body, field string
	}{
		{"no device", "", `{"outcome":"working"}`, "Device-Id"},
		{"a device id with spaces", "not a device id at all", `{"outcome":"working"}`, "Device-Id"},
		{"no outcome", testDevice, `{}`, "outcome"},
		{"an unknown outcome", testDevice, `{"outcome":"meh"}`, "outcome"},
		{"an unknown problem", testDevice, `{"outcome":"broken","problem":"aliens"}`, "problem"},
		{"a problem with a working charger", testDevice, `{"outcome":"working","problem":"payment"}`, "problem"},
		{"an unknown field", testDevice, `{"outcome":"working","name":"x"}`, "body"},
		{"not JSON", testDevice, `outcome=working`, "body"},
		{"a body too large", testDevice, `{"outcome":"working","problem":"` + strings.Repeat("x", 2000) + `"}`, "body"},
	}
	for _, c := range cases {
		rec := send(t, h, http.MethodPost, url, c.device, "application/json", c.body)
		var body errorBody
		_ = json.Unmarshal(rec.Body.Bytes(), &body)
		if rec.Code != http.StatusBadRequest || body.Error.Fields[c.field] == "" {
			t.Errorf("%s: status %d, fields %v; want 400 naming %s", c.name, rec.Code, body.Error.Fields, c.field)
		}
	}

	if rec := send(t, h, http.MethodPost, url, testDevice, "text/plain", `{"outcome":"working"}`); rec.Code != http.StatusUnsupportedMediaType {
		t.Errorf("text/plain: status %d, want 415", rec.Code)
	}
	if rec := send(t, h, http.MethodPost, "/v1/stations/no_such_station/reports", testDevice, "application/json", `{"outcome":"working"}`); rec.Code != http.StatusNotFound {
		t.Errorf("unknown station: status %d, want 404", rec.Code)
	}
}

func TestReportRateLimit(t *testing.T) {
	h, slugs := newTestServerWith(t, reports.Limits{Device: []reports.Limit{{Per: time.Hour, Max: 1}}})
	url := "/v1/stations/" + slugs["Kavaratti Jetty"] + "/reports"
	if rec := send(t, h, http.MethodPost, url, testDevice, "application/json", `{"outcome":"working"}`); rec.Code != http.StatusCreated {
		t.Fatalf("first report: %d %s", rec.Code, rec.Body)
	}
	rec := send(t, h, http.MethodPost, url, testDevice, "application/json", `{"outcome":"working"}`)
	if rec.Code != http.StatusTooManyRequests {
		t.Fatalf("second report: status %d, want 429", rec.Code)
	}
	if ra := rec.Header().Get("Retry-After"); ra == "" || ra == "0" {
		t.Errorf("Retry-After %q", ra)
	}
}

func TestReportWithdraw(t *testing.T) {
	h, slugs := newTestServer(t)
	url := "/v1/stations/" + slugs["Kavaratti Hospital"] + "/reports"
	if rec := send(t, h, http.MethodPost, url, testDevice, "application/json", `{"outcome":"working"}`); rec.Code != http.StatusCreated {
		t.Fatalf("report: %d %s", rec.Code, rec.Body)
	}

	rec := send(t, h, http.MethodDelete, url+"/latest", testDevice, "", "")
	if rec.Code != http.StatusOK {
		t.Fatalf("withdraw: status %d %s", rec.Code, rec.Body)
	}
	var st store.Station
	if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil {
		t.Fatal(err)
	}
	if len(st.Evidence) != 0 {
		t.Errorf("evidence after withdrawing: %+v", st.Evidence)
	}

	rec = send(t, h, http.MethodDelete, url+"/latest", testDevice, "", "")
	var body errorBody
	_ = json.Unmarshal(rec.Body.Bytes(), &body)
	if rec.Code != http.StatusNotFound || body.Error.Code != "no_report" {
		t.Errorf("withdraw again: status %d, code %q", rec.Code, body.Error.Code)
	}
	if rec := send(t, h, http.MethodDelete, url+"/latest", "", "", ""); rec.Code != http.StatusBadRequest {
		t.Errorf("withdraw without a device: status %d", rec.Code)
	}
}

func TestClientIP(t *testing.T) {
	req := httptest.NewRequest(http.MethodPost, "/", nil)
	req.RemoteAddr = "172.18.0.5:41234"
	req.Header.Set("X-Forwarded-For", "203.0.113.9, 198.51.100.7")
	if got := clientIP(req, false); got != "172.18.0.5" {
		t.Errorf("without a trusted proxy: %q", got)
	}
	// The proxy appends the address it saw; anything before it came from
	// the client and may be made up.
	if got := clientIP(req, true); got != "198.51.100.7" {
		t.Errorf("behind a trusted proxy: %q", got)
	}
	req.Header.Del("X-Forwarded-For")
	if got := clientIP(req, true); got != "172.18.0.5" {
		t.Errorf("trusted proxy, no header: %q", got)
	}
}
