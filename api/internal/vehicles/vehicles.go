// Package vehicles is the list of electric cars sold in India, with the
// plugs and charging speeds their makers state, and which station plugs
// each car can use. The list is curated by hand in data/vehicles.json;
// every record cites where its numbers come from.
package vehicles

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"strings"

	"github.com/prasanth-surya/voltmap/api/data"
)

type Source struct {
	URL       string   `json:"url"`
	Publisher string   `json:"publisher"`
	Fields    []string `json:"fields"`
}

type Vehicle struct {
	ID        string `json:"id"`
	Make      string `json:"make"`
	Model     string `json:"model"`
	Variant   string `json:"variant"`
	Trims     string `json:"trims"` // the trims and editions the record covers
	OnSale    bool   `json:"on_sale"`
	Years     string `json:"years"`
	Body      string `json:"body"`
	FleetOnly bool   `json:"fleet_only"`

	BatteryKWh *float64 `json:"battery_kwh"`
	RangeKm    *float64 `json:"range_km"`
	RangeCycle string   `json:"range_cycle"`

	ACInlet      string    `json:"ac_inlet"` // "" when not known
	ACMaxKW      *float64  `json:"ac_max_kw"`
	ACOptionsKW  []float64 `json:"ac_options_kw"`
	ACTimeHours  *float64  `json:"ac_time_hours"`
	ACTimeWindow string    `json:"ac_time_window"`

	DCInlet      *string  `json:"dc_inlet"`
	DCMaxKW      *float64 `json:"dc_max_kw"` // nil when not published: no cap
	DCTimeMin    *float64 `json:"dc_time_min"`
	DCTimeWindow string   `json:"dc_time_window"`

	// The car's portable charger works from a 15 A household socket.
	Portable15A *bool `json:"portable_15a"`
	// No source names the plug; it is CCS2 because that is India's DC
	// standard for cars and the car has sourced DC charging.
	PlugInferred bool `json:"plug_inferred"`

	Sources    []Source `json:"sources"`
	Notes      string   `json:"notes"`
	Confidence string   `json:"confidence"` // high, medium or low

	// Station connector types the car can use, worked out from its inlets.
	Plugs []string `json:"plugs"`
}

type List struct {
	Checked  string    `json:"checked"` // when the list was last checked against its sources
	Vehicles []Vehicle `json:"vehicles"`
}

// A car plugs straight into a station connector of the same standard.
// Bharat AC-001 sockets are industrial IEC 60309 outlets: they fit the
// fleet cars built for them, not a Type 2 inlet without an adapter cable.
// Bharat DC-001 chargers use the GB/T connector, so a GB/T inlet (early
// fleet Tigor EVs, the e-Verito) fits them; full-voltage GB/T fast chargers
// are left out, as these 72 V cars may not work on them. An empty inlet is
// not known, and matches nothing.
var (
	acPlugs = map[string]string{"type2": "type2", "type1": "type1", "bharat_ac001": "bharat_ac001", "other": "", "": ""}
	dcPlugs = map[string]string{"ccs2": "ccs2", "bharat_dc001": "bharat_dc001", "chademo": "chademo", "gbt_dc": "bharat_dc001"}
)

// Shipped loads the list built into the API.
func Shipped() (List, error) {
	return Load(data.Files, "vehicles.json")
}

// Load reads a list and checks every record, reporting all problems at once.
func Load(fsys fs.FS, name string) (List, error) {
	raw, err := fs.ReadFile(fsys, name)
	if err != nil {
		return List{}, err
	}
	var l List
	dec := json.NewDecoder(strings.NewReader(string(raw)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&l); err != nil {
		return List{}, fmt.Errorf("%s: %w", name, err)
	}

	var problems []string
	seen := map[string]bool{}
	for i := range l.Vehicles {
		v := &l.Vehicles[i]
		bad := func(format string, args ...any) {
			problems = append(problems, fmt.Sprintf("%s: %s", v.ID, fmt.Sprintf(format, args...)))
		}
		if v.ID == "" || v.Make == "" || v.Model == "" {
			bad("needs an id, make and model")
		}
		if seen[v.ID] {
			bad("duplicate id")
		}
		seen[v.ID] = true
		if _, ok := acPlugs[v.ACInlet]; !ok {
			bad("unknown ac_inlet %q", v.ACInlet)
		}
		if v.DCInlet != nil {
			if _, ok := dcPlugs[*v.DCInlet]; !ok {
				bad("unknown dc_inlet %q", *v.DCInlet)
			}
		}
		for name, n := range map[string]*float64{"dc_max_kw": v.DCMaxKW, "ac_max_kw": v.ACMaxKW} {
			if n != nil && *n <= 0 {
				bad("%s must be positive", name)
			}
		}
		if len(v.Sources) == 0 {
			bad("no source")
		}
		for _, s := range v.Sources {
			if !strings.HasPrefix(s.URL, "https://") {
				bad("source %q is not https", s.URL)
			}
		}
		if v.Confidence != "high" && v.Confidence != "medium" && v.Confidence != "low" {
			bad("unknown confidence %q", v.Confidence)
		}
		v.Plugs = plugs(*v)
	}
	if len(problems) > 0 {
		return List{}, errors.New("vehicles: " + strings.Join(problems, "; "))
	}
	return l, nil
}

// plugs lists the station connector types a car can use: DC first, then
// AC, then a household socket through its portable charger.
func plugs(v Vehicle) []string {
	out := []string{}
	if v.DCInlet != nil {
		out = append(out, dcPlugs[*v.DCInlet])
	}
	if p := acPlugs[v.ACInlet]; p != "" {
		out = append(out, p)
	}
	if v.Portable15A != nil && *v.Portable15A {
		out = append(out, "socket_15a")
	}
	return out
}
