package bee

import (
	"context"
	"testing"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

var snapshot = time.Date(2025, 10, 26, 0, 0, 0, 0, time.UTC)

func fetchAll(t *testing.T) map[string]sources.RawStation {
	t.Helper()
	got, err := New("testdata/stations.json", snapshot).Fetch(context.Background(), nil)
	if err != nil {
		t.Fatal(err)
	}
	by := map[string]sources.RawStation{}
	for _, s := range got {
		by[s.ExternalID] = s
	}
	return by
}

type conn struct {
	code    string
	kw      float64
	qty     int
	current string
}

func TestFetchKeepsCarStationsWithGoodLocations(t *testing.T) {
	got := fetchAll(t)
	if len(got) != 4 {
		t.Errorf("got %d stations, want 4", len(got))
	}
	if _, ok := got["evs_fb5f7606bd"]; ok {
		t.Error("kept a two-wheeler-only station")
	}
	if _, ok := got["evs_ac5347d9b5"]; ok {
		t.Error("kept a station BEE's coordinates put in the wrong place")
	}
}

func TestFetchMapsStations(t *testing.T) {
	got := fetchAll(t)
	cases := []struct {
		id, operator, city, address string
		conns                       []conn
	}{
		{"evs_ab43cebc2f", "Tata Power", "Port Blair",
			"Gennext Motors, Pahargaon, Ground Floor New, Pahargaon, Port Blair, Andaman And Nicobar Islands 744103",
			[]conn{{"ccs2", 25, 1, "dc"}}},
		{"evs_e5f9f07c3b", "BPCL", "Agnampudi", "AGANAMPUDI, NEAR TOLL GATE, NH-5",
			[]conn{{"type2", 7, 1, "ac"}, {"ccs2", 60, 1, "dc"}, {"ccs2", 60, 1, "dc"}}},
		{"evs_0d6210ad74", "Reliance BP", "Delhi", "M/S. Tirupati Buildings & Offices (P) Ltd, Sec-10 Dwarka City Centre, New Delhi 110075",
			// Bharat DC-001 tops out near 15 kW, so the listed 30 kW is dropped.
			[]conn{{"ccs2", 60, 18, "dc"}, {"type2", 7.5, 1, "ac"}, {"bharat_dc001", 0, 30, "dc"}}},
		{"evs_08a6802168", "Sun mobility", "Delhi", "Bindapur Terminal Binda Pur Road Delhi, Delhi Is 110059",
			[]conn{{"bharat_ac001", 3.3, 3, "ac"}, {"bharat_dc001", 15, 1, "dc"}}},
	}
	for _, c := range cases {
		s, ok := got[c.id]
		if !ok {
			t.Errorf("%s missing", c.id)
			continue
		}
		if s.Source != "bee" || s.Name != "" || s.OperatorText != c.operator || s.City != c.city || s.Address != c.address {
			t.Errorf("%s: source %q name %q operator %q city %q address %q", c.id, s.Source, s.Name, s.OperatorText, s.City, s.Address)
		}
		if s.Access != sources.AccessPublic || !s.Active || s.SourceUpdated == nil || !s.SourceUpdated.Equal(snapshot) {
			t.Errorf("%s: access %q active %v updated %v", c.id, s.Access, s.Active, s.SourceUpdated)
		}
		if len(s.Evidence) != 1 || s.Evidence[0].Kind != "listing" || s.Evidence[0].Status != "working" || !s.Evidence[0].ObservedAt.Equal(snapshot) {
			t.Errorf("%s: evidence %+v, want one listing as of the snapshot", c.id, s.Evidence)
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

func TestFetchMissingFile(t *testing.T) {
	if _, err := New("testdata/nope.json", snapshot).Fetch(context.Background(), nil); err == nil {
		t.Error("no error for a missing file")
	}
}

func TestCleanAddress(t *testing.T) {
	cases := map[string]string{
		"20,Outer Ring Road,Btm Layout,Bengaluru": "20, Outer Ring Road, Btm Layout, Bengaluru",
		"Gennext Motors , Pahargaon":              "Gennext Motors, Pahargaon",
		"AGANAMPUDI, NEAR TOLL GATE, NH-5, , City=AGNAMPUDI, District=VISAKHAPATNAM, State=Andhra Pradesh": "AGANAMPUDI, NEAR TOLL GATE, NH-5",
	}
	for in, want := range cases {
		if got := cleanAddress(in); got != want {
			t.Errorf("cleanAddress(%q) = %q, want %q", in, got, want)
		}
	}
}
