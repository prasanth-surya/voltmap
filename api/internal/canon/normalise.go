package canon

import (
	"math"
	"regexp"
	"strings"
	"unicode"

	"github.com/prasanth-surya/voltmap/api/internal/sources"
)

// Words that say nothing about which station it is.
var genericWords = map[string]bool{
	"ev": true, "charging": true, "station": true, "stations": true,
	"charger": true, "chargers": true, "point": true, "points": true,
	"ltd": true, "pvt": true,
}

// NameNorm gives the form of a station name used for matching: lowercase,
// no punctuation, no generic words. The original is kept for display.
func NameNorm(s string) string {
	words := strings.Fields(clean(s))
	kept := words[:0]
	for _, w := range words {
		if !genericWords[w] {
			kept = append(kept, w)
		}
	}
	return strings.Join(kept, " ")
}

// OperatorNorm gives the form of an operator name used for alias lookup.
func OperatorNorm(s string) string {
	return strings.Join(strings.Fields(clean(s)), " ")
}

// clean lowercases s and turns everything but letters, marks and digits
// into spaces. Marks are kept so Indic scripts survive.
func clean(s string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsMark(r) || unicode.IsDigit(r) {
			return unicode.ToLower(r)
		}
		return ' '
	}, s)
}

// InIndia reports whether a point is on Indian land or within 3 km of it.
// The bounding box is checked first, as it rules out most bad points
// cheaply.
func InIndia(lat, lon float64) bool {
	if lat < 6 || lat > 37 || lon < 68 || lon > 98 {
		return false
	}
	indiaOnce.Do(loadIndia)
	return india.contains(lat, lon)
}

// RoundCoord rounds a coordinate to 6 decimals, about 10 cm.
func RoundCoord(v float64) float64 {
	return math.Round(v*1e6) / 1e6
}

var pincodeRe = regexp.MustCompile(`(?:^|\D)([1-9]\d{2}) ?(\d{3})(?:\D|$)`)

// Pincode returns the first six-digit Indian pincode found in the given
// strings, or "".
func Pincode(texts ...string) string {
	for _, t := range texts {
		if m := pincodeRe.FindStringSubmatch(t); m != nil {
			return m[1] + m[2]
		}
	}
	return ""
}

// MergeConnectors folds connectors with the same type and power into one,
// summing quantities. Order of first appearance is kept.
func MergeConnectors(in []sources.RawConnector) []sources.RawConnector {
	type key struct {
		code  string
		power float64
		known bool
	}
	out := make([]sources.RawConnector, 0, len(in))
	index := map[key]int{}
	for _, c := range in {
		if c.Quantity < 1 {
			c.Quantity = 1
		}
		k := key{code: c.TypeCode}
		if c.PowerKW != nil {
			k.power, k.known = *c.PowerKW, true
		}
		if i, ok := index[k]; ok {
			out[i].Quantity += c.Quantity
			continue
		}
		index[k] = len(out)
		out = append(out, c)
	}
	return out
}

// Normalise tidies a station from any source before it is stored. It
// reports false for a station whose position is outside India.
func Normalise(s sources.RawStation) (sources.RawStation, bool) {
	if !InIndia(s.Lat, s.Lon) {
		return s, false
	}
	s.Name = strings.TrimSpace(s.Name)
	s.OperatorText = strings.TrimSpace(s.OperatorText)
	s.Address = strings.TrimSpace(s.Address)
	s.Lat, s.Lon = RoundCoord(s.Lat), RoundCoord(s.Lon)
	s.Pincode = Pincode(s.Pincode, s.Address)
	s.Connectors = MergeConnectors(s.Connectors)
	return s, true
}
