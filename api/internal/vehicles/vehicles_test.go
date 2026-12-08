package vehicles

import (
	"os"
	"slices"
	"strings"
	"testing"
	"testing/fstest"
)

func load(t *testing.T, body string) (List, error) {
	t.Helper()
	return Load(fstest.MapFS{"vehicles.json": {Data: []byte(body)}}, "vehicles.json")
}

func TestLoadDerivesPlugs(t *testing.T) {
	body, err := os.ReadFile("testdata/good.json")
	if err != nil {
		t.Fatal(err)
	}
	l, err := load(t, string(body))
	if err != nil {
		t.Fatal(err)
	}
	if l.Checked != "2026-12-07" || len(l.Vehicles) != 3 {
		t.Fatalf("checked %q, %d vehicles", l.Checked, len(l.Vehicles))
	}
	want := map[string][]string{
		// DC and AC plugs, and a household socket through the portable charger.
		"example-hatch-30": {"ccs2", "type2", "socket_15a"},
		// Bharat plugs only fit cars built for them.
		"example-fleet": {"bharat_dc001", "bharat_ac001"},
		// No DC charging.
		"example-city-ac": {"type2", "socket_15a"},
	}
	for _, v := range l.Vehicles {
		if !slices.Equal(v.Plugs, want[v.ID]) {
			t.Errorf("%s plugs %v, want %v", v.ID, v.Plugs, want[v.ID])
		}
	}
}

func TestLoadRejectsBadRecords(t *testing.T) {
	good, err := os.ReadFile("testdata/good.json")
	if err != nil {
		t.Fatal(err)
	}
	cases := []struct{ name, from, to, want string }{
		{"duplicate id", `"id": "example-fleet"`, `"id": "example-hatch-30"`, "duplicate id"},
		{"unknown DC plug", `"dc_inlet": "ccs2"`, `"dc_inlet": "ccs3"`, "dc_inlet"},
		{"unknown AC plug", `"ac_inlet": "type2", "ac_max_kw": 7.2`, `"ac_inlet": "type9", "ac_max_kw": 7.2`, "ac_inlet"},
		{"DC power that is not positive", `"dc_max_kw": 50`, `"dc_max_kw": 0`, "dc_max_kw"},
		{"no source", `"sources": [{"url": "https://example.com/city", "publisher": "Example", "fields": ["ac_max_kw"]}]`, `"sources": []`, "source"},
		{"source not https", `"url": "https://example.com/hatch"`, `"url": "http://example.com/hatch"`, "https"},
		{"unknown confidence", `"confidence": "medium"`, `"confidence": "sure"`, "confidence"},
	}
	for _, c := range cases {
		if !strings.Contains(string(good), c.from) {
			t.Fatalf("%s: fixture lacks %s", c.name, c.from)
		}
		_, err := load(t, strings.Replace(string(good), c.from, c.to, 1))
		if err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: error %v, want one mentioning %q", c.name, err, c.want)
		}
	}
}

func TestLoadAllowsUnknowns(t *testing.T) {
	good, err := os.ReadFile("testdata/good.json")
	if err != nil {
		t.Fatal(err)
	}
	// An older car whose DC limit nobody published, and a fleet car whose AC
	// plug is not stated: kept, with no limit and no AC plug.
	body := strings.Replace(string(good), `"dc_max_kw": 50`, `"dc_max_kw": null`, 1)
	body = strings.Replace(body, `"ac_inlet": "bharat_ac001"`, `"ac_inlet": null`, 1)
	l, err := load(t, body)
	if err != nil {
		t.Fatal(err)
	}
	if l.Vehicles[0].DCMaxKW != nil || !slices.Equal(l.Vehicles[1].Plugs, []string{"bharat_dc001"}) {
		t.Errorf("unknowns: dc %v, fleet plugs %v", l.Vehicles[0].DCMaxKW, l.Vehicles[1].Plugs)
	}
}

func TestGBTInletUsesBharatDC(t *testing.T) {
	good, err := os.ReadFile("testdata/good.json")
	if err != nil {
		t.Fatal(err)
	}
	// Bharat DC-001 chargers use the GB/T connector.
	l, err := load(t, strings.Replace(string(good), `"dc_inlet": "bharat_dc001"`, `"dc_inlet": "gbt_dc"`, 1))
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(l.Vehicles[1].Plugs, []string{"bharat_dc001", "bharat_ac001"}) {
		t.Errorf("GB/T car plugs %v", l.Vehicles[1].Plugs)
	}
}

func TestShippedList(t *testing.T) {
	l, err := Shipped()
	if err != nil {
		t.Fatalf("the shipped list does not load: %v", err)
	}
	if len(l.Vehicles) == 0 {
		t.Error("the shipped list is empty")
	}
}
