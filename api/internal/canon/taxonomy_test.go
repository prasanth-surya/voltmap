package canon

import (
	"encoding/json"
	"testing"

	"github.com/prasanth-surya/voltmap/api/data"
)

func kw(v float64) *float64 { return &v }

func TestFromOCM(t *testing.T) {
	tests := []struct {
		name   string
		typeID int
		power  *float64
		want   string
	}{
		{"CCS2 fast charger", 33, kw(60), CCS2},
		{"Type 2 socket", 25, kw(7.4), Type2},
		{"Type 2 tethered", 1036, kw(22), Type2},
		{"CHAdeMO", 2, kw(50), CHAdeMO},
		{"GB/T DC at 15 kW is Bharat DC-001", 1040, kw(15), BharatDC001},
		{"GB/T DC without power is Bharat DC-001", 1040, nil, BharatDC001},
		{"GB/T DC at 60 kW is full GB/T", 1040, kw(60), GBTDC},
		{"CEE 3 Pin at 3.3 kW is Bharat AC-001", 16, kw(3.3), BharatAC001},
		{"IEC 60309 3-pin is Bharat AC-001", 34, kw(3.3), BharatAC001},
		{"Type M domestic socket", 1043, kw(3), Socket15A},
		{"Type 1", 1, kw(7.2), Type1},
		{"OCM unknown", 0, kw(1.1), Unknown},
		{"type OCM added later", 9999, nil, Unknown},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := FromOCM(tt.typeID, tt.power); got != tt.want {
				t.Errorf("FromOCM(%d) = %q, want %q", tt.typeID, got, tt.want)
			}
		})
	}
}

func TestFromOSM(t *testing.T) {
	tests := []struct {
		socket string
		power  *float64
		want   string
	}{
		{"type2_combo", kw(60), CCS2},
		{"ccs2", nil, CCS2},
		{"ccs", kw(24), CCS2},
		{"type2", kw(22), Type2},
		{"type2_cable", kw(22), Type2},
		{"chademo", kw(50), CHAdeMO},
		{"gb_dc", kw(15), BharatDC001},
		{"gb_dc", kw(60), GBTDC},
		{"bharat_dc001", nil, BharatDC001},
		{"bharat_ac001", kw(3.3), BharatAC001},
		{"cee_blue", kw(3.3), BharatAC001},
		{"bs546", kw(3.3), Socket15A},
		{"bs1363", nil, Socket15A},
		{"type1", kw(7.2), Type1},
		{"tesla_supercharger", kw(150), Proprietary},
		{"type7", kw(3.3), Unknown}, // not an OSM socket; mappers use it for Ather's scooter plug
		{"multi", nil, Unknown},
	}
	for _, tt := range tests {
		if got := FromOSM(tt.socket, tt.power); got != tt.want {
			t.Errorf("FromOSM(%q) = %q, want %q", tt.socket, got, tt.want)
		}
	}
}

func TestCurrentOf(t *testing.T) {
	for code, want := range map[string]string{
		CCS2: "dc", CHAdeMO: "dc", BharatDC001: "dc", GBTDC: "dc",
		Type2: "ac", BharatAC001: "ac", Socket15A: "ac", Type1: "ac",
		Proprietary: "unknown", Unknown: "unknown",
	} {
		if got := CurrentOf(code); got != want {
			t.Errorf("CurrentOf(%q) = %q, want %q", code, got, want)
		}
	}
}

func TestCleanPower(t *testing.T) {
	tests := []struct {
		name string
		code string
		in   *float64
		want *float64
	}{
		{"normal CCS2", CCS2, kw(60), kw(60)},
		{"rounds to one decimal", Type2, kw(7.3999999), kw(7.4)},
		{"missing", CCS2, nil, nil},
		{"zero", CCS2, kw(0), nil},
		{"negative", Type2, kw(-3), nil},
		{"typo: a million kW Type 2 socket", Type2, kw(1_000_000), nil},
		{"typo: 1200 kW CCS2", CCS2, kw(1200), nil},
		{"unlisted code uses the unknown limit", "made_up", kw(100), kw(100)},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := CleanPower(tt.code, tt.in)
			switch {
			case got == nil && tt.want == nil:
			case got == nil || tt.want == nil || *got != *tt.want:
				t.Errorf("CleanPower(%s, %v) = %v, want %v", tt.code, deref(tt.in), deref(got), deref(tt.want))
			}
		})
	}
}

// Every code the mappers return must exist in the seeded taxonomy, or the
// connectors insert fails on its foreign key.
func TestCodesMatchTaxonomyFile(t *testing.T) {
	raw, err := data.Files.ReadFile("connector_taxonomy.json")
	if err != nil {
		t.Fatal(err)
	}
	var rows []struct{ Code string }
	if err := json.Unmarshal(raw, &rows); err != nil {
		t.Fatal(err)
	}
	inFile := map[string]bool{}
	for _, r := range rows {
		inFile[r.Code] = true
	}
	for _, c := range Codes {
		if !inFile[c] {
			t.Errorf("code %q missing from connector_taxonomy.json", c)
		}
	}
	if len(rows) != len(Codes) {
		t.Errorf("taxonomy file has %d codes, Codes has %d", len(rows), len(Codes))
	}
}

func deref(p *float64) any {
	if p == nil {
		return nil
	}
	return *p
}
