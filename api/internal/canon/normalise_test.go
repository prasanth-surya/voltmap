package canon

import (
	"testing"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

func TestNameNorm(t *testing.T) {
	cases := []struct{ in, want string }{
		{"Celectric EV Charging Station", "celectric"},
		{"Tata Power - EZ Charge, Phoenix Mall", "tata power ez charge phoenix mall"},
		{"  Statiq   Charging Point ", "statiq"},
		{"Hotel Sukh-Sagar Inn", "hotel sukh sagar inn"},
		{"Jio-bp pulse Pvt. Ltd.", "jio bp pulse"},
		{"EV Chargers", ""},
		{"चार्जिंग स्टेशन Pune", "चार्जिंग स्टेशन pune"},
	}
	for _, c := range cases {
		if got := NameNorm(c.in); got != c.want {
			t.Errorf("NameNorm(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestOperatorNorm(t *testing.T) {
	cases := []struct{ in, want string }{
		{"Tata Power", "tata power"},
		{"Bolt.Earth", "bolt earth"},
		{"JIO-BP  Pulse", "jio bp pulse"},
		{"", ""},
	}
	for _, c := range cases {
		if got := OperatorNorm(c.in); got != c.want {
			t.Errorf("OperatorNorm(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestInIndia(t *testing.T) {
	cases := []struct {
		lat, lon float64
		want     bool
	}{
		{20.12765, 73.812294, true}, // Nashik
		{8.115, 77.55, true},        // Kanyakumari
		{0, 0, false},
		{73.81, 20.12, false}, // lat and lon swapped
		{51.5, -0.12, false},  // London
	}
	for _, c := range cases {
		if got := InIndia(c.lat, c.lon); got != c.want {
			t.Errorf("InIndia(%v, %v) = %v, want %v", c.lat, c.lon, got, c.want)
		}
	}
}

func TestRoundCoord(t *testing.T) {
	if got := RoundCoord(20.127654999); got != 20.127655 {
		t.Errorf("RoundCoord = %v, want 20.127655", got)
	}
}

func TestPincode(t *testing.T) {
	cases := []struct {
		in   []string
		want string
	}{
		{[]string{"422004"}, "422004"},
		{[]string{"560 001"}, "560001"},
		{[]string{"4220041"}, ""},
		{[]string{"", "Plot 12, MIDC, Pune 411014"}, "411014"},
		{[]string{"012345"}, ""}, // pincodes never start with 0
		{nil, ""},
	}
	for _, c := range cases {
		if got := Pincode(c.in...); got != c.want {
			t.Errorf("Pincode(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestMergeConnectors(t *testing.T) {
	kw := func(v float64) *float64 { return &v }
	in := []sources.RawConnector{
		{TypeCode: CCS2, PowerKW: kw(60), Quantity: 1, Current: "dc"},
		{TypeCode: Type2, PowerKW: kw(7.4), Quantity: 2, Current: "ac"},
		{TypeCode: CCS2, PowerKW: kw(60), Quantity: 1, Current: "dc"},
		{TypeCode: CCS2, PowerKW: nil, Quantity: 1, Current: "dc"},
		{TypeCode: CCS2, PowerKW: kw(30), Quantity: 0, Current: "dc"},
	}
	got := MergeConnectors(in)
	want := []struct {
		code string
		kw   float64 // 0 means nil
		qty  int
	}{
		{CCS2, 60, 2},
		{Type2, 7.4, 2},
		{CCS2, 0, 1},
		{CCS2, 30, 1},
	}
	if len(got) != len(want) {
		t.Fatalf("got %d connectors, want %d: %+v", len(got), len(want), got)
	}
	for i, w := range want {
		g := got[i]
		gkw := 0.0
		if g.PowerKW != nil {
			gkw = *g.PowerKW
		}
		if g.TypeCode != w.code || gkw != w.kw || g.Quantity != w.qty {
			t.Errorf("connector %d = %s %v kW x%d, want %s %v kW x%d", i, g.TypeCode, gkw, g.Quantity, w.code, w.kw, w.qty)
		}
	}
}
