// Package bee reads the Bureau of Energy Efficiency's list of public
// charging stations, as extracted to JSON by the
// shrinivas-sn/ev-charging-stations-api mirror (backend/data/stations.json).
// BEE publishes the list as a PDF with no licence; it is used with
// attribution to BEE.
package bee

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// File imports one snapshot of the list. BEE dates each PDF ("till 26th
// October 2025"); that date becomes every record's source update time, so
// fresher sources win on precedence ties.
type File struct {
	Path     string
	Snapshot time.Time
}

func New(path string, snapshot time.Time) *File {
	return &File{Path: path, Snapshot: snapshot}
}

func (f *File) Name() string { return "bee" }

type station struct {
	ID              string   `json:"id"`
	Operator        string   `json:"operator"`
	State           string   `json:"state"`
	City            string   `json:"city"`
	Address         string   `json:"address"`
	Latitude        float64  `json:"latitude"`
	Longitude       float64  `json:"longitude"`
	LocationQuality string   `json:"location_quality"`
	VehicleClasses  []string `json:"vehicle_classes"`
	Chargers        []struct {
		TypeRaw string `json:"type_raw"`
		Count   int    `json:"count"`
		Guns    []struct {
			Standard string   `json:"standard"`
			KW       *float64 `json:"kw"`
		} `json:"guns"`
	} `json:"chargers"`
}

// Fetch reads the whole file; since is ignored.
func (f *File) Fetch(_ context.Context, _ *time.Time) ([]sources.RawStation, error) {
	b, err := os.ReadFile(f.Path)
	if err != nil {
		return nil, fmt.Errorf("bee: %w", err)
	}
	var raws []json.RawMessage
	if err := json.Unmarshal(b, &raws); err != nil {
		return nil, fmt.Errorf("bee: %w", err)
	}
	out := make([]sources.RawStation, 0, len(raws))
	for _, raw := range raws {
		var s station
		if err := json.Unmarshal(raw, &s); err != nil {
			return nil, fmt.Errorf("bee: decode station: %w", err)
		}
		// Half the list serves only two- and three-wheelers, and the mirror
		// flags coordinates it found broken (longitude copied from latitude).
		if !slices.Contains(s.VehicleClasses, "car") || s.LocationQuality != "ok" {
			continue
		}
		rs := f.station(s)
		rs.Raw = raw
		out = append(out, rs)
	}
	return out, nil
}

func (f *File) station(s station) sources.RawStation {
	updated := f.Snapshot
	rs := sources.RawStation{
		Source:        "bee",
		ExternalID:    s.ID,
		OperatorText:  strings.TrimSpace(s.Operator),
		Address:       cleanAddress(s.Address),
		City:          titleIfShouting(strings.TrimSpace(s.City)),
		State:         s.State,
		Lat:           s.Latitude,
		Lon:           s.Longitude,
		Access:        sources.AccessPublic, // BEE lists public charging stations
		Active:        true,
		SourceUpdated: &updated,
		// Being on the official list is evidence the station worked when
		// the list was made, and nothing more recent.
		Evidence: []sources.Evidence{{Kind: "listing", Status: "working", ObservedAt: f.Snapshot}},
	}
	for _, c := range s.Chargers {
		for _, g := range c.Guns {
			code, ok := standards[g.Standard]
			if !ok {
				continue // light-EV plugs serve two- and three-wheelers only
			}
			rs.Connectors = append(rs.Connectors, sources.RawConnector{
				SourceType: c.TypeRaw,
				TypeCode:   code,
				PowerKW:    canon.CleanPower(code, g.KW),
				Quantity:   max(c.Count, 1),
				Current:    canon.CurrentOf(code),
			})
		}
	}
	return rs
}

// The mirror's standard names; LEV_AC and LEV_DC are left out on purpose.
var standards = map[string]string{
	"CCS2":         canon.CCS2,
	"TYPE2_AC":     canon.Type2,
	"CHADEMO":      canon.CHAdeMO,
	"BHARAT_DC001": canon.BharatDC001,
	"BHARAT_AC001": canon.BharatAC001,
}

var (
	// BPCL rows end with ", City=…, District=…, State=…".
	bpclTail = regexp.MustCompile(`,?\s*City=.*$`)
	commas   = regexp.MustCompile(`\s*,[\s,]*`)
)

// cleanAddress drops BPCL's key=value tail and writes every comma as ", ".
func cleanAddress(a string) string {
	a = bpclTail.ReplaceAllString(a, "")
	a = commas.ReplaceAllString(a, ", ")
	return strings.Trim(strings.TrimSpace(a), ", ")
}

// titleIfShouting turns an all-caps name such as "AGNAMPUDI" into
// "Agnampudi" and leaves mixed case alone.
func titleIfShouting(s string) string {
	if s != strings.ToUpper(s) {
		return s
	}
	words := strings.Fields(strings.ToLower(s))
	for i, w := range words {
		words[i] = strings.ToUpper(w[:1]) + w[1:]
	}
	return strings.Join(words, " ")
}
