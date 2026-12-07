// Package osm reads charging stations from OpenStreetMap through an
// Overpass API server. Data is ODbL licensed and must be attributed.
package osm

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// Every charging station in India, ways and relations as their centre.
// India has a few hundred, so one weekly query is enough; Overpass has no
// way to report deletions, so incremental queries would miss removals.
// "meta" adds each element's last edit time, used as evidence.
const Query = `[out:json][timeout:240];` +
	`area["ISO3166-1"="IN"][admin_level=2]->.in;` +
	`nwr["amenity"="charging_station"](area.in);` +
	`out center meta;`

type Client struct {
	URL       string // the interpreter endpoint
	UserAgent string // Overpass servers refuse requests without one
	HTTP      *http.Client
	Backoff   time.Duration
	Retries   int
}

func New(url, userAgent string) *Client {
	return &Client{
		URL:       url,
		UserAgent: userAgent,
		HTTP:      &http.Client{Timeout: 5 * time.Minute},
		Backoff:   time.Minute,
		Retries:   3,
	}
}

func (c *Client) Name() string { return "osm" }

type response struct {
	Elements []json.RawMessage `json:"elements"`
	Remark   string            `json:"remark"`
}

type element struct {
	Type      string                      `json:"type"`
	ID        int64                       `json:"id"`
	Lat       float64                     `json:"lat"`
	Lon       float64                     `json:"lon"`
	Center    *struct{ Lat, Lon float64 } `json:"center"`
	Timestamp *time.Time                  `json:"timestamp"`
	Tags      map[string]string           `json:"tags"`
}

// Fetch always returns every station; since is ignored.
func (c *Client) Fetch(ctx context.Context, _ *time.Time) ([]sources.RawStation, error) {
	var res response
	err := sources.Retry(ctx, c.URL, c.Backoff, c.Retries, func() (int, error) {
		return c.post(ctx, &res)
	})
	if err != nil {
		return nil, err
	}
	// Overpass reports a query that ran out of time or memory with a 200
	// and a remark, alongside whatever it managed to return.
	if strings.Contains(res.Remark, "error") {
		return nil, fmt.Errorf("osm: overpass: %s", res.Remark)
	}

	out := make([]sources.RawStation, 0, len(res.Elements))
	for _, raw := range res.Elements {
		var e element
		if err := json.Unmarshal(raw, &e); err != nil {
			return nil, fmt.Errorf("osm: decode element: %w", err)
		}
		if !forCars(e.Tags) {
			continue
		}
		s := station(e)
		stored, err := withoutMappers(raw)
		if err != nil {
			return nil, err
		}
		s.Raw = stored
		out = append(out, s)
	}
	return out, nil
}

func (c *Client) post(ctx context.Context, v *response) (int, error) {
	body := url.Values{"data": {Query}}.Encode()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.URL, strings.NewReader(body))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("User-Agent", c.UserAgent)
	resp, err := c.HTTP.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return resp.StatusCode, nil
	}
	if err := json.NewDecoder(resp.Body).Decode(v); err != nil {
		return 0, fmt.Errorf("osm: decode response: %w", err)
	}
	return http.StatusOK, nil
}

// forCars drops what a car cannot use: chargers tagged motorcar=no, bus
// depots, and scooter battery swap points with no plug.
func forCars(t map[string]string) bool {
	if t["motorcar"] == "no" {
		return false
	}
	if (t["bus"] == "yes" || t["hgv"] == "yes") && t["motorcar"] != "yes" {
		return false
	}
	swap := t["charging_station:battery_swapping"]
	if (swap == "yes" || swap == "only") && len(socketKeys(t)) == 0 && t["capacity"] == "" {
		return false
	}
	return true
}

func station(e element) sources.RawStation {
	t := e.Tags
	lat, lon := e.Lat, e.Lon
	if e.Center != nil {
		lat, lon = e.Center.Lat, e.Center.Lon
	}
	return sources.RawStation{
		Source:       "osm",
		ExternalID:   fmt.Sprintf("%s/%d", e.Type, e.ID),
		Name:         first(t, "name:en", "name"),
		OperatorText: first(t, "operator", "network", "brand"),
		Address:      address(t),
		City:         first(t, "addr:city", "addr:district"),
		State:        t["addr:state"],
		Pincode:      t["addr:postcode"],
		Lat:          lat,
		Lon:          lon,
		Access:       access(t["access"]),
		Active:       true,
		FeeText:      fee(t),
		Connectors:   connectors(t),
		Evidence:     evidence(e),
		// The element's last edit is when OSM last changed what it says.
		SourceUpdated: e.Timestamp,
	}
}

// evidence: the last edit is a weak sign the station was there and
// working then; check_date is a mapper confirming it on that day.
func evidence(e element) []sources.Evidence {
	var out []sources.Evidence
	if e.Timestamp != nil {
		out = append(out, sources.Evidence{Kind: "listing", Status: "working", ObservedAt: *e.Timestamp})
	}
	if d, err := time.Parse(time.DateOnly, strings.TrimSpace(e.Tags["check_date"])); err == nil {
		out = append(out, sources.Evidence{Kind: "verified", Status: "working", ObservedAt: d, Note: "Checked by a mapper"})
	}
	return out
}

// withoutMappers drops who edited the element; only the time is kept.
func withoutMappers(raw json.RawMessage) (json.RawMessage, error) {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil {
		return nil, fmt.Errorf("osm: decode element: %w", err)
	}
	for _, k := range []string{"user", "uid", "changeset"} {
		delete(fields, k)
	}
	return json.Marshal(fields)
}

func first(t map[string]string, keys ...string) string {
	for _, k := range keys {
		if v := strings.TrimSpace(t[k]); v != "" {
			return v
		}
	}
	return ""
}

func address(t map[string]string) string {
	if v := first(t, "addr:full", "address"); v != "" {
		return v
	}
	var parts []string
	for _, k := range []string{"addr:housenumber", "addr:street", "addr:place", "addr:suburb"} {
		if v := strings.TrimSpace(t[k]); v != "" {
			parts = append(parts, v)
		}
	}
	return strings.Join(parts, ", ")
}

func access(v string) string {
	switch v {
	case "private", "no":
		return sources.AccessPrivate
	case "customers", "permit", "destination":
		return sources.AccessRestricted
	}
	return sources.AccessPublic
}

func fee(t map[string]string) string {
	if v := strings.TrimSpace(t["charge"]); v != "" {
		return v
	}
	if t["fee"] == "no" {
		return "Free"
	}
	return ""
}

// socketKeys lists the socket types tagged, such as "type2_combo" from
// socket:type2_combo, sorted so connectors come out in a stable order.
func socketKeys(t map[string]string) []string {
	var keys []string
	for k := range t {
		if name, ok := strings.CutPrefix(k, "socket:"); ok && !strings.Contains(name, ":") {
			keys = append(keys, name)
		}
	}
	slices.Sort(keys)
	return keys
}

func connectors(t map[string]string) []sources.RawConnector {
	var out []sources.RawConnector
	for _, socket := range socketKeys(t) {
		counts := strings.Split(t["socket:"+socket], ";")
		outputs := strings.Split(t["socket:"+socket+":output"], ";")
		// "2;2;2" with "120 kW;90 kW;60 kW" lists three groups of two.
		if len(counts) > 1 && len(counts) == len(outputs) {
			for i := range counts {
				out = append(out, connector(socket, counts[i], outputs[i]))
			}
			continue
		}
		out = append(out, connector(socket, strings.Join(counts, ";"), maxPowerText(outputs)))
	}
	if len(out) > 0 {
		return out
	}
	// No sockets: a capacity or a station output still says something.
	capacity, hasCap := smallCount(t["capacity"])
	output := parsePower(t["charging_station:output"])
	if !hasCap && output == nil {
		return nil
	}
	return []sources.RawConnector{{
		SourceType: "capacity",
		TypeCode:   canon.Unknown,
		PowerKW:    canon.CleanPower(canon.Unknown, output),
		Quantity:   capacity,
		Current:    "unknown",
	}}
}

func connector(socket, count, output string) sources.RawConnector {
	power := parsePower(output)
	qty := 0
	for _, c := range strings.Split(count, ";") {
		n, err := strconv.Atoi(strings.TrimSpace(c))
		switch {
		case err == nil && n > 0:
			qty += n
		case power == nil:
			power = parsePower(c) // some mappers write the power here: socket:type2=50kw
		}
	}
	code := canon.FromOSM(socket, power)
	return sources.RawConnector{
		SourceType: "socket:" + socket,
		TypeCode:   code,
		PowerKW:    canon.CleanPower(code, power),
		Quantity:   max(qty, 1),
		Current:    canon.CurrentOf(code),
	}
}

func maxPowerText(outputs []string) string {
	best, bestKW := "", 0.0
	for _, o := range outputs {
		if p := parsePower(o); p != nil && *p > bestKW {
			best, bestKW = o, *p
		}
	}
	return best
}

// smallCount reads a capacity as a number of plugs. Values above 20 are
// almost always parking spaces, so they count as one.
func smallCount(v string) (int, bool) {
	n, err := strconv.Atoi(strings.TrimSpace(v))
	if err != nil || n < 1 {
		return 1, false
	}
	if n > 20 {
		return 1, true
	}
	return n, true
}

var powerRe = regexp.MustCompile(`(?i)^\s*([0-9]+(?:\.[0-9]+)?)\s*(kw|w)?\s*$`)

// parsePower reads "60", "60 kW", "43kW" or "7400 W" as kilowatts. A bare
// number above 1000 is taken as watts.
func parsePower(v string) *float64 {
	m := powerRe.FindStringSubmatch(v)
	if m == nil {
		return nil
	}
	f, err := strconv.ParseFloat(m[1], 64)
	if err != nil || f <= 0 {
		return nil
	}
	if strings.EqualFold(m[2], "w") || (m[2] == "" && f > 1000) {
		f /= 1000
	}
	return &f
}
