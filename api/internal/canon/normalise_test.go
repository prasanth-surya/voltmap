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
		place    string
		lat, lon float64
		want     bool
	}{
		{"Nashik", 20.12765, 73.812294, true},
		{"Kanyakumari", 8.115, 77.55, true},
		{"Leh", 34.1526, 77.5771, true},
		{"Kolkata", 22.5726, 88.3639, true},
		{"Port Blair, Andamans", 11.6234, 92.7265, true},
		{"Kavaratti, Lakshadweep", 10.5626, 72.6369, true},
		{"Null Island", 0, 0, false},
		{"lat and lon swapped", 73.81, 20.12, false},
		{"London", 51.5, -0.12, false},
		{"Tibet, inside India's bounding box", 30.0, 90.0, false},
		{"Bay of Bengal", 12.0, 90.0, false},
		{"Arabian Sea off Kerala", 10.417, 75.497, false},
		{"Lahore", 31.5497, 74.3436, false},
		{"Kathmandu", 27.7172, 85.324, false},
	}
	for _, c := range cases {
		if got := InIndia(c.lat, c.lon); got != c.want {
			t.Errorf("InIndia(%s: %v, %v) = %v, want %v", c.place, c.lat, c.lon, got, c.want)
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

func TestNormalise(t *testing.T) {
	kw := func(v float64) *float64 { return &v }
	in := sources.RawStation{
		Source:     "ocm",
		ExternalID: "1",
		Name:       "  Celectric EV Charging Station ",
		Address:    "Dindori Road, Nashik 422004",
		Pincode:    "",
		Lat:        20.1276549999,
		Lon:        73.8122940001,
		Connectors: []sources.RawConnector{
			{TypeCode: CCS2, PowerKW: kw(60), Quantity: 1},
			{TypeCode: CCS2, PowerKW: kw(60), Quantity: 1},
		},
	}
	got, ok := Normalise(in)
	if !ok {
		t.Fatal("rejected a station in Nashik")
	}
	if got.Name != "Celectric EV Charging Station" {
		t.Errorf("Name = %q", got.Name)
	}
	if got.Lat != 20.127655 || got.Lon != 73.812294 {
		t.Errorf("position = %v, %v", got.Lat, got.Lon)
	}
	if got.Pincode != "422004" {
		t.Errorf("Pincode = %q, want it taken from the address", got.Pincode)
	}
	if len(got.Connectors) != 1 || got.Connectors[0].Quantity != 2 {
		t.Errorf("connectors not merged: %+v", got.Connectors)
	}
	if len(in.Connectors) != 2 || in.Connectors[0].Quantity != 1 {
		t.Error("Normalise changed its input")
	}

	in.Lat, in.Lon = 23.75, 53.32 // a pin in the Gulf
	if _, ok := Normalise(in); ok {
		t.Error("accepted a station outside India")
	}
}
