package canon

import (
	"math"
	"testing"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

var testAliases = map[string]string{"statiq": "statiq", "tata power": "tata_power"}

func kwp(v float64) *float64 { return &v }

func ocmRecord() sources.RawStation {
	return sources.RawStation{
		Source:       "ocm",
		ExternalID:   "1",
		Name:         "Statiq Phoenix Mall",
		OperatorText: "Statiq",
		Address:      "Viman Nagar",
		City:         "Pune",
		State:        "Maharashtra",
		Pincode:      "411014",
		Lat:          18.562,
		Lon:          73.917,
		Access:       sources.AccessPublic,
		Active:       true,
		Connectors:   []sources.RawConnector{{TypeCode: CCS2, PowerKW: kwp(60), Quantity: 1, Current: "dc"}},
	}
}

func osmRecord() sources.RawStation {
	return sources.RawStation{
		Source:     "osm",
		ExternalID: "node/9",
		Name:       "Phoenix Marketcity EV",
		Lat:        18.5622, // about 22 m north of the OCM pin
		Lon:        73.917,
		Access:     sources.AccessUnknown,
		Active:     true,
		FeeText:    "₹18 per kWh",
		Connectors: []sources.RawConnector{
			{TypeCode: CCS2, PowerKW: kwp(60), Quantity: 2, Current: "dc"},
			{TypeCode: Type2, PowerKW: kwp(7.4), Quantity: 1, Current: "ac"},
		},
	}
}

func TestMergeSingleSource(t *testing.T) {
	m := Merge([]sources.RawStation{ocmRecord()}, testAliases)
	if m.Name != "Statiq Phoenix Mall" || m.City != "Pune" || m.Pincode != "411014" {
		t.Errorf("fields not copied: %+v", m)
	}
	if m.OperatorSlug != "statiq" || m.OperatorText != "Statiq" {
		t.Errorf("operator = %q / %q", m.OperatorSlug, m.OperatorText)
	}
	if m.Access != sources.AccessPublic || !m.Active || m.SourceCount != 1 {
		t.Errorf("access %q, active %v, sources %d", m.Access, m.Active, m.SourceCount)
	}
	for _, f := range []string{"name", "operator", "address", "lat_lon", "access"} {
		if m.FieldSources[f] != "ocm" {
			t.Errorf("field %s from %q, want ocm", f, m.FieldSources[f])
		}
	}
	// name 0.1 + operator 0.2 + address 0.1 + a connector with power 0.3
	if math.Abs(m.Quality-0.7) > 1e-9 {
		t.Errorf("Quality = %v, want 0.7", m.Quality)
	}
}

func TestMergePrecedence(t *testing.T) {
	m := Merge([]sources.RawStation{osmRecord(), ocmRecord()}, testAliases)
	if m.Name != "Statiq Phoenix Mall" || m.FieldSources["name"] != "ocm" {
		t.Errorf("name %q from %s, want the OCM name", m.Name, m.FieldSources["name"])
	}
	if m.Lat != 18.562 || m.FieldSources["lat_lon"] != "ocm" {
		t.Errorf("position %v from %s, want the OCM pin", m.Lat, m.FieldSources["lat_lon"])
	}
	if m.FeeText != "₹18 per kWh" || m.FieldSources["fee_text"] != "osm" {
		t.Errorf("fee %q from %s, want OSM's since OCM has none", m.FeeText, m.FieldSources["fee_text"])
	}
	if m.Access != sources.AccessPublic {
		t.Errorf("Access = %q; unknown must not win", m.Access)
	}
	if m.SourceCount != 2 {
		t.Errorf("SourceCount = %d", m.SourceCount)
	}
	// Both pins within 50 m adds 0.2.
	if math.Abs(m.Quality-0.9) > 1e-9 {
		t.Errorf("Quality = %v, want 0.9", m.Quality)
	}

	manual := sources.RawStation{Source: "manual", Name: "Phoenix Marketcity", Active: true}
	m = Merge([]sources.RawStation{ocmRecord(), manual}, testAliases)
	if m.Name != "Phoenix Marketcity" || m.FieldSources["name"] != "manual" {
		t.Errorf("manual edit lost: %q from %s", m.Name, m.FieldSources["name"])
	}
}

func TestMergeConnectorsAcrossSources(t *testing.T) {
	m := Merge([]sources.RawStation{ocmRecord(), osmRecord()}, testAliases)
	want := []struct {
		code   string
		kw     float64
		qty    int
		source string
	}{
		{CCS2, 60, 2, "ocm"},
		{Type2, 7.4, 1, "osm"},
	}
	if len(m.Connectors) != len(want) {
		t.Fatalf("connectors = %+v", m.Connectors)
	}
	for i, w := range want {
		c := m.Connectors[i]
		if c.TypeCode != w.code || *c.PowerKW != w.kw || c.Quantity != w.qty || c.Source != w.source {
			t.Errorf("connector %d = %s %v kW x%d from %s, want %s %v kW x%d from %s",
				i, c.TypeCode, *c.PowerKW, c.Quantity, c.Source, w.code, w.kw, w.qty, w.source)
		}
	}
}

func TestMergeActive(t *testing.T) {
	down := ocmRecord()
	down.Active = false
	if !Merge([]sources.RawStation{down, osmRecord()}, nil).Active {
		t.Error("inactive although OSM still lists it")
	}
	gone := osmRecord()
	gone.Active = false
	if Merge([]sources.RawStation{down, gone}, nil).Active {
		t.Error("active although every source marks it down")
	}
}

func TestMergePrefersNewerRecordFromSameSource(t *testing.T) {
	old, newer := ocmRecord(), ocmRecord()
	t1 := time.Date(2025, 1, 1, 0, 0, 0, 0, time.UTC)
	t2 := time.Date(2026, 6, 1, 0, 0, 0, 0, time.UTC)
	old.SourceUpdated, newer.SourceUpdated = &t1, &t2
	newer.Name = "Statiq Phoenix Marketcity"
	m := Merge([]sources.RawStation{old, newer}, nil)
	if m.Name != "Statiq Phoenix Marketcity" {
		t.Errorf("Name = %q, want the newer record's", m.Name)
	}
	if m.LastUpdate == nil || !m.LastUpdate.Equal(t2) {
		t.Errorf("LastUpdate = %v", m.LastUpdate)
	}
}

func TestMergeUsesResolvedOperator(t *testing.T) {
	hotel := ocmRecord()
	hotel.OperatorText = "Hotel Sukhsagar"
	osm := osmRecord()
	osm.OperatorText = "Tata Power"
	m := Merge([]sources.RawStation{hotel, osm}, testAliases)
	if m.OperatorSlug != "tata_power" || m.OperatorText != "Tata Power" || m.FieldSources["operator"] != "osm" {
		t.Errorf("operator = %q / %q from %s, want the one that resolves", m.OperatorSlug, m.OperatorText, m.FieldSources["operator"])
	}
}

func TestMergeInfersOperatorFromName(t *testing.T) {
	aliases := map[string]string{"tata power": "tata_power", "shell": "shell_recharge", "jio bp": "jio_bp_pulse"}
	cases := []struct{ name, operator, want string }{
		{"Tata Power Charging Station", "", "tata_power"},
		{"Jio-bp pulse, Whitefield", "", "jio_bp_pulse"},
		{"Shellwood Residency", "", ""}, // whole words only
		{"Hotel Tata Power Colony", "", ""},
		{"Tata Power Charging Station", "Shell", "shell_recharge"}, // the operator field wins
	}
	for _, c := range cases {
		s := ocmRecord()
		s.Name, s.OperatorText = c.name, c.operator
		if got := Merge([]sources.RawStation{s}, aliases).OperatorSlug; got != c.want {
			t.Errorf("name %q, operator %q: slug = %q, want %q", c.name, c.operator, got, c.want)
		}
	}
}

func TestDisplayName(t *testing.T) {
	cases := []struct {
		m        Merged
		operator string // the known operator's own name, if resolved
		want     string
	}{
		{Merged{Name: "Statiq Phoenix Mall", OperatorText: "Statiq", City: "Pune"}, "Statiq", "Statiq Phoenix Mall"},
		{Merged{OperatorText: "KAZAM", City: "Bengaluru"}, "Kazam", "Kazam, Bengaluru"},
		{Merged{OperatorText: "BPCL", City: "Agnampudi"}, "", "BPCL, Agnampudi"},
		{Merged{OperatorText: "BPCL"}, "", "BPCL"},
		{Merged{City: "Pune"}, "", "EV charging station, Pune"},
		{Merged{}, "", "EV charging station"},
	}
	for _, c := range cases {
		if got := c.m.DisplayName(c.operator); got != c.want {
			t.Errorf("DisplayName(%+v, %q) = %q, want %q", c.m, c.operator, got, c.want)
		}
	}
}
