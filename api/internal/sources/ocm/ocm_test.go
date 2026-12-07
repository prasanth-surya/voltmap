package ocm

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// fakeOCM serves the recorded fixtures. failures makes the first n /poi/
// calls answer with that status instead.
type fakeOCM struct {
	t         *testing.T
	failWith  int
	failures  int
	poiCalls  int
	lastQuery url.Values
}

func (f *fakeOCM) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if got := r.Header.Get("X-API-Key"); got != "test-key" {
		f.t.Errorf("X-API-Key = %q, want test-key", got)
	}
	var file string
	switch r.URL.Path {
	case "/referencedata/":
		file = "testdata/referencedata.json"
	case "/poi/":
		f.poiCalls++
		f.lastQuery = r.URL.Query()
		if f.poiCalls <= f.failures {
			w.WriteHeader(f.failWith)
			return
		}
		file = "testdata/poi.json"
	default:
		http.NotFound(w, r)
		return
	}
	b, err := os.ReadFile(file)
	if err != nil {
		f.t.Fatal(err)
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b)
}

func newTestClient(t *testing.T, f *fakeOCM) *Client {
	t.Helper()
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	c := New("test-key")
	c.BaseURL = srv.URL
	c.Backoff = time.Millisecond
	return c
}

func fetchAll(t *testing.T) map[string]sources.RawStation {
	t.Helper()
	c := newTestClient(t, &fakeOCM{t: t})
	got, err := c.Fetch(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 9 {
		t.Fatalf("got %d stations, want 9", len(got))
	}
	byID := map[string]sources.RawStation{}
	for _, s := range got {
		byID[s.ExternalID] = s
	}
	return byID
}

type conn struct {
	code    string
	kw      float64 // 0 means unknown
	qty     int
	current string
}

func connectors(s sources.RawStation) []conn {
	var out []conn
	for _, c := range s.Connectors {
		kw := 0.0
		if c.PowerKW != nil {
			kw = *c.PowerKW
		}
		out = append(out, conn{c.TypeCode, kw, c.Quantity, c.Current})
	}
	return out
}

func TestFetchMapsStations(t *testing.T) {
	got := fetchAll(t)

	cases := []struct {
		id       string
		operator string
		access   string
		active   bool
		conns    []conn
	}{
		{"472811", "Tata Power", "public", true, []conn{{"ccs2", 120, 2, "dc"}, {"ccs2", 120, 2, "dc"}}},
		{"479436", "", "public", true, []conn{{"unknown", 0, 1, "unknown"}}},
		{"509422", "", "restricted", true, []conn{{"unknown", 180, 2, "dc"}, {"unknown", 120, 2, "dc"}, {"unknown", 60, 2, "dc"}}},
		{"514454", "EVee Buddy", "public", false, []conn{{"type2", 7, 1, "ac"}}},
		{"313952", "Tata Power", "public", true, []conn{{"ccs2", 25, 1, "dc"}, {"bharat_dc001", 3.3, 3, "dc"}, {"type2", 7.4, 1, "ac"}}},
		{"464531", "GE WattStation", "public", true, []conn{{"ccs2", 0, 9, "dc"}}},
	}
	for _, c := range cases {
		s, ok := got[c.id]
		if !ok {
			t.Errorf("station %s missing", c.id)
			continue
		}
		if s.Source != "ocm" {
			t.Errorf("%s: Source = %q", c.id, s.Source)
		}
		if s.OperatorText != c.operator {
			t.Errorf("%s: OperatorText = %q, want %q", c.id, s.OperatorText, c.operator)
		}
		if s.Access != c.access {
			t.Errorf("%s: Access = %q, want %q", c.id, s.Access, c.access)
		}
		if s.Active != c.active {
			t.Errorf("%s: Active = %v, want %v", c.id, s.Active, c.active)
		}
		gc := connectors(s)
		if len(gc) != len(c.conns) {
			t.Errorf("%s: connectors = %v, want %v", c.id, gc, c.conns)
			continue
		}
		for i := range gc {
			if gc[i] != c.conns[i] {
				t.Errorf("%s: connector %d = %v, want %v", c.id, i, gc[i], c.conns[i])
			}
		}
	}
}

func TestFetchMapsAddressAndDates(t *testing.T) {
	s := fetchAll(t)["472811"]
	if s.Name == "" || s.City == "" || s.State == "" {
		t.Errorf("name, city or state empty: %+v", s)
	}
	if s.Pincode != "281202" {
		t.Errorf("Pincode = %q", s.Pincode)
	}
	if s.FeeText == "" {
		t.Error("FeeText empty, the record has a UsageCost")
	}
	if s.Lat < 27.6 || s.Lat > 27.7 || s.Lon < 77.7 || s.Lon > 77.8 {
		t.Errorf("position = %v, %v", s.Lat, s.Lon)
	}
	if s.SourceUpdated == nil || s.SourceUpdated.IsZero() {
		t.Error("SourceUpdated not set")
	}
	if s.Connectors[0].SourceType != "CCS (Type 2)" {
		t.Errorf("SourceType = %q", s.Connectors[0].SourceType)
	}
	if !strings.Contains(string(s.Raw), "472811") {
		t.Error("Raw does not hold the original record")
	}
}

func TestFetchQuery(t *testing.T) {
	f := &fakeOCM{t: t}
	c := newTestClient(t, f)

	if _, err := c.Fetch(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	for k, want := range map[string]string{"countrycode": "IN", "compact": "true", "verbose": "false", "includecomments": "true"} {
		if got := f.lastQuery.Get(k); got != want {
			t.Errorf("%s = %q, want %q", k, got, want)
		}
	}
	if f.lastQuery.Has("modifiedsince") {
		t.Error("full run sent modifiedsince")
	}

	since := time.Date(2026, 12, 1, 5, 30, 0, 0, time.FixedZone("IST", 5*3600+1800))
	if _, err := c.Fetch(context.Background(), &since); err != nil {
		t.Fatal(err)
	}
	if got := f.lastQuery.Get("modifiedsince"); got != "2026-12-01T00:00:00Z" {
		t.Errorf("modifiedsince = %q, want 2026-12-01T00:00:00Z", got)
	}
}

func TestFetchRetriesOnRateLimit(t *testing.T) {
	f := &fakeOCM{t: t, failWith: http.StatusTooManyRequests, failures: 2}
	c := newTestClient(t, f)
	got, err := c.Fetch(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 9 || f.poiCalls != 3 {
		t.Errorf("got %d stations after %d calls, want 9 after 3", len(got), f.poiCalls)
	}
}

func TestFetchDoesNotRetryForbidden(t *testing.T) {
	f := &fakeOCM{t: t, failWith: http.StatusForbidden, failures: 5}
	c := newTestClient(t, f)
	_, err := c.Fetch(context.Background(), nil)
	var he *sources.HTTPError
	if !errors.As(err, &he) || he.Status != http.StatusForbidden {
		t.Fatalf("err = %v, want HTTP 403", err)
	}
	if f.poiCalls != 1 {
		t.Errorf("poi called %d times, want 1", f.poiCalls)
	}
}

func TestFetchEvidence(t *testing.T) {
	got := fetchAll(t)
	at := func(v string) time.Time {
		ts, err := time.Parse(time.RFC3339, v)
		if err != nil {
			t.Fatal(err)
		}
		return ts
	}
	cases := []struct {
		id   string
		want []sources.Evidence
	}{
		{"472811", []sources.Evidence{{Kind: "verified", Status: "working", ObservedAt: at("2026-01-12T16:55:00Z")}}},
		{"514454", []sources.Evidence{{Kind: "verified", Status: "broken", ObservedAt: at("2026-12-04T04:20:00Z")}}},
		{"469383", []sources.Evidence{{Kind: "verified", Status: "broken", ObservedAt: at("2025-11-17T09:04:00Z")}}},
		{"497874", []sources.Evidence{
			{Kind: "verified", Status: "working", ObservedAt: at("2026-10-19T06:49:00Z")},
			{Kind: "checkin", Status: "working", ObservedAt: at("2026-10-19T06:49:02.577Z"), Note: "Charged successfully"},
		}},
	}
	for _, c := range cases {
		s := got[c.id]
		if len(s.Evidence) != len(c.want) {
			t.Errorf("%s: evidence %+v, want %+v", c.id, s.Evidence, c.want)
			continue
		}
		for i, w := range c.want {
			e := s.Evidence[i]
			if e.Kind != w.Kind || e.Status != w.Status || !e.ObservedAt.Equal(w.ObservedAt) || e.Note != w.Note {
				t.Errorf("%s: evidence %d = %+v, want %+v", c.id, i, e, w)
			}
		}
	}
	if !got["469383"].Active {
		t.Error("a temporarily unavailable station was marked inactive")
	}
	if raw := string(got["497874"].Raw); strings.Contains(raw, "UserComments") || strings.Contains(raw, "test-user") {
		t.Error("check-ins, with user names, were kept in the raw record")
	}
}
