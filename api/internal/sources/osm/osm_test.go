package osm

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

type fakeOverpass struct {
	t        *testing.T
	failWith int
	failures int
	calls    int
	query    string
	agent    string
}

func (f *fakeOverpass) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.calls++
	body, _ := io.ReadAll(r.Body)
	form, _ := url.ParseQuery(string(body))
	f.query, f.agent = form.Get("data"), r.Header.Get("User-Agent")
	if f.calls <= f.failures {
		w.WriteHeader(f.failWith)
		return
	}
	b, err := os.ReadFile("testdata/overpass.json")
	if err != nil {
		f.t.Fatal(err)
	}
	w.Header().Set("Content-Type", "application/json")
	_, _ = w.Write(b)
}

func newTestClient(t *testing.T, f *fakeOverpass) *Client {
	t.Helper()
	srv := httptest.NewServer(f)
	t.Cleanup(srv.Close)
	c := New(srv.URL, "test-agent/1.0")
	c.Backoff = time.Millisecond
	return c
}

type conn struct {
	code    string
	kw      float64 // 0 means unknown
	qty     int
	current string
}

func fetchAll(t *testing.T) map[string]sources.RawStation {
	t.Helper()
	got, err := newTestClient(t, &fakeOverpass{t: t}).Fetch(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]sources.RawStation{}
	for _, s := range got {
		by[s.ExternalID] = s
	}
	return by
}

func TestFetchSkipsNonCarChargers(t *testing.T) {
	got := fetchAll(t)
	if len(got) != 10 {
		t.Errorf("got %d stations, want 10", len(got))
	}
	for _, id := range []string{"way/858680571", "node/7083796927", "node/9740697395"} {
		if _, ok := got[id]; ok {
			t.Errorf("%s is a bus depot, a battery swap point or not for cars, but was kept", id)
		}
	}
}

func TestFetchMapsStations(t *testing.T) {
	got := fetchAll(t)
	cases := []struct {
		id, name, operator, access, fee string
		conns                           []conn
	}{
		{"node/9780694390", "Zeon Charging station", "Zeon Network", "public", "",
			[]conn{{"chademo", 50, 1, "dc"}, {"ccs2", 50, 1, "dc"}}},
		{"node/12090459397", "", "Zeon", "public", "",
			[]conn{{"socket_15a", 3.3, 1, "ac"}, {"type2", 22, 1, "ac"}, {"ccs2", 120, 2, "dc"}, {"ccs2", 90, 2, "dc"}, {"ccs2", 60, 2, "dc"}}},
		{"node/13624573647", "", "EESL", "public", "",
			[]conn{{"chademo", 60, 1, "dc"}, {"type2", 22, 1, "ac"}, {"ccs2", 60, 1, "dc"}}},
		{"node/10609400587", "", "Electriva", "public", "",
			[]conn{{"unknown", 60, 1, "unknown"}}},
		{"node/12596454002", "", "Ather energy", "public", "1 INR",
			[]conn{{"unknown", 3, 1, "unknown"}}},
		{"node/8919501650", "Tata Motors True Sai Works FC", "Tata Power EZ Charge", "restricted", "",
			[]conn{{"unknown", 0, 1, "unknown"}}},
		{"node/9956542246", "Zeon Charging Station", "Zeon Network", "public", "Free",
			[]conn{{"type2", 43, 1, "ac"}}},
		{"node/6116153836", "", "PowerUP", "public", "", nil},
		{"node/10137291010", "Zeon Charging", "Zeon Network", "public", "",
			[]conn{{"type2", 0, 1, "ac"}}}, // 50 kW is impossible for Type 2, so dropped
	}
	for _, c := range cases {
		s, ok := got[c.id]
		if !ok {
			t.Errorf("%s missing", c.id)
			continue
		}
		if s.Source != "osm" || s.Name != c.name || s.OperatorText != c.operator || s.Access != c.access || s.FeeText != c.fee || !s.Active {
			t.Errorf("%s: source %q name %q operator %q access %q fee %q active %v",
				c.id, s.Source, s.Name, s.OperatorText, s.Access, s.FeeText, s.Active)
		}
		var gc []conn
		for _, x := range s.Connectors {
			kw := 0.0
			if x.PowerKW != nil {
				kw = *x.PowerKW
			}
			gc = append(gc, conn{x.TypeCode, kw, x.Quantity, x.Current})
		}
		if len(gc) != len(c.conns) {
			t.Errorf("%s: connectors %v, want %v", c.id, gc, c.conns)
			continue
		}
		for i := range gc {
			if gc[i] != c.conns[i] {
				t.Errorf("%s: connector %d = %v, want %v", c.id, i, gc[i], c.conns[i])
			}
		}
	}
}

func TestFetchUsesWayCentre(t *testing.T) {
	s := fetchAll(t)["way/1221529119"]
	if s.Lat < 18.45 || s.Lat > 18.46 || s.Lon < 73.80 || s.Lon > 73.81 {
		t.Errorf("position = %v, %v; want the way's centre", s.Lat, s.Lon)
	}
	if !strings.Contains(string(s.Raw), "1221529119") {
		t.Error("Raw does not hold the element")
	}
}

func TestFetchQuery(t *testing.T) {
	f := &fakeOverpass{t: t}
	if _, err := newTestClient(t, f).Fetch(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`area["ISO3166-1"="IN"]`, `"amenity"="charging_station"`, "out center meta"} {
		if !strings.Contains(f.query, want) {
			t.Errorf("query %q lacks %s", f.query, want)
		}
	}
	if f.agent != "test-agent/1.0" {
		t.Errorf("User-Agent = %q", f.agent)
	}
}

func TestFetchRetriesWhenBusy(t *testing.T) {
	f := &fakeOverpass{t: t, failWith: http.StatusGatewayTimeout, failures: 2}
	if _, err := newTestClient(t, f).Fetch(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if f.calls != 3 {
		t.Errorf("%d calls, want 3", f.calls)
	}
}

func TestFetchStopsOnBadRequest(t *testing.T) {
	f := &fakeOverpass{t: t, failWith: http.StatusBadRequest, failures: 9}
	_, err := newTestClient(t, f).Fetch(context.Background(), nil)
	var he *sources.HTTPError
	if !errors.As(err, &he) || he.Status != http.StatusBadRequest || f.calls != 1 {
		t.Errorf("err = %v after %d calls, want one HTTP 400", err, f.calls)
	}
}

func TestParsePower(t *testing.T) {
	cases := map[string]float64{"60": 60, "60 kW": 60, "3.3 kW": 3.3, "43kW": 43, "22kw": 22, "7400 W": 7.4, "3300": 3.3, "": 0, "fast": 0}
	for in, want := range cases {
		got := 0.0
		if p := parsePower(in); p != nil {
			got = *p
		}
		if got != want {
			t.Errorf("parsePower(%q) = %v, want %v", in, got, want)
		}
	}
}

func TestEvidence(t *testing.T) {
	edited := time.Date(2025, 3, 4, 10, 0, 0, 0, time.UTC)
	checked := time.Date(2026, 5, 2, 0, 0, 0, 0, time.UTC)

	if got := evidence(element{Tags: map[string]string{}}); len(got) != 0 {
		t.Errorf("no dates gave evidence %+v", got)
	}

	got := evidence(element{Timestamp: &edited, Tags: map[string]string{"check_date": "2026-05-02"}})
	want := []sources.Evidence{
		{Kind: "listing", Status: "working", ObservedAt: edited},
		{Kind: "verified", Status: "working", ObservedAt: checked, Note: "Checked by a mapper"},
	}
	if len(got) != len(want) {
		t.Fatalf("evidence %+v, want %+v", got, want)
	}
	for i := range want {
		if got[i].Kind != want[i].Kind || got[i].Status != want[i].Status || !got[i].ObservedAt.Equal(want[i].ObservedAt) || got[i].Note != want[i].Note {
			t.Errorf("evidence %d = %+v, want %+v", i, got[i], want[i])
		}
	}

	if got := evidence(element{Tags: map[string]string{"check_date": "last spring"}}); len(got) != 0 {
		t.Errorf("an unreadable check_date gave evidence %+v", got)
	}
}

func TestWithoutMappers(t *testing.T) {
	raw := []byte(`{"type":"node","id":1,"timestamp":"2025-03-04T10:00:00Z","user":"someone","uid":42,"changeset":7,"tags":{"amenity":"charging_station"}}`)
	got, err := withoutMappers(raw)
	if err != nil {
		t.Fatal(err)
	}
	for _, field := range []string{"someone", `"uid"`, `"changeset"`} {
		if strings.Contains(string(got), field) {
			t.Errorf("%s kept in %s", field, got)
		}
	}
	if !strings.Contains(string(got), "2025-03-04") {
		t.Errorf("timestamp lost: %s", got)
	}
}

func TestStationLastEdit(t *testing.T) {
	edited := time.Date(2025, 3, 4, 10, 0, 0, 0, time.UTC)
	s := station(element{Type: "node", ID: 1, Timestamp: &edited, Tags: map[string]string{"amenity": "charging_station"}})
	if s.SourceUpdated == nil || !s.SourceUpdated.Equal(edited) {
		t.Errorf("SourceUpdated = %v, want the element's last edit", s.SourceUpdated)
	}
	if s := station(element{Type: "node", ID: 2, Tags: map[string]string{}}); s.SourceUpdated != nil {
		t.Errorf("no timestamp gave SourceUpdated %v", s.SourceUpdated)
	}
}
