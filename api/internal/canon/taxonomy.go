// Package canon turns source records into canonical stations.
package canon

import "math"

// Connector type codes, matching data/connector_taxonomy.json.
const (
	CCS2        = "ccs2"
	Type2       = "type2"
	CHAdeMO     = "chademo"
	BharatDC001 = "bharat_dc001"
	BharatAC001 = "bharat_ac001"
	GBTDC       = "gbt_dc"
	Socket15A   = "socket_15a"
	Type1       = "type1"
	Proprietary = "proprietary"
	Unknown     = "unknown"
)

// Codes lists every code the mappers can return.
var Codes = []string{CCS2, Type2, CHAdeMO, BharatDC001, BharatAC001, GBTDC, Socket15A, Type1, Proprietary, Unknown}

// bharatDCMaxKW separates Bharat DC-001 (10 to 15 kW) from full GB/T DC
// chargers, which share the same plug.
const bharatDCMaxKW = 20

// FromOCM maps an Open Charge Map ConnectionTypeID to a taxonomy code.
// OCM has no Indian types: Bharat DC-001 is listed as GB/T DC, and Bharat
// AC-001 as an industrial IEC 60309 or "CEE 3 Pin" socket.
func FromOCM(typeID int, powerKW *float64) string {
	switch typeID {
	case 33: // CCS (Type 2)
		return CCS2
	case 25, 1036: // Type 2 socket, Type 2 tethered
		return Type2
	case 2: // CHAdeMO
		return CHAdeMO
	case 1040: // GB-T DC
		if powerKW != nil && *powerKW > bharatDCMaxKW {
			return GBTDC
		}
		return BharatDC001
	case 4, 16, 34, 35: // Blue Commando, CEE 3 Pin, IEC 60309 3-pin and 5-pin
		return BharatAC001
	case 3, 13, 23, 28, 1043: // BS1363, Europlug, CEE 7/5, Schuko, Type M
		return Socket15A
	case 1: // Type 1 (J1772)
		return Type1
	default:
		return Unknown
	}
}

// FromOSM maps an OpenStreetMap socket key, the part after "socket:", to a
// taxonomy code. GB/T DC follows the same power rule as FromOCM.
func FromOSM(socket string, powerKW *float64) string {
	switch socket {
	case "type2_combo", "ccs2", "ccs":
		return CCS2
	case "type2", "type2_cable":
		return Type2
	case "chademo":
		return CHAdeMO
	case "gb_dc":
		if powerKW != nil && *powerKW > bharatDCMaxKW {
			return GBTDC
		}
		return BharatDC001
	case "bharat_dc001":
		return BharatDC001
	case "bharat_ac001", "cee_blue":
		return BharatAC001
	case "bs546", "bs1363", "type_d", "schuko":
		return Socket15A
	case "type1":
		return Type1
	case "tesla_supercharger", "tesla_destination", "tesla_standard", "nacs":
		return Proprietary
	default:
		return Unknown
	}
}

// maxKW is the highest believable rating per type. Sources contain typos
// such as a 1,000,000 kW Type 2 socket; those ratings are dropped, not capped.
var maxKW = map[string]float64{
	CCS2:        500,
	Type2:       44,
	CHAdeMO:     150,
	BharatDC001: bharatDCMaxKW,
	BharatAC001: 10,
	GBTDC:       250,
	Socket15A:   3.7,
	Type1:       19.2,
	Proprietary: 50,
	Unknown:     500,
}

// CleanPower returns the rating rounded to one decimal, or nil when it is
// missing, not positive, or impossible for the connector type.
func CleanPower(code string, kw *float64) *float64 {
	if kw == nil || *kw <= 0 || math.IsNaN(*kw) {
		return nil
	}
	limit, ok := maxKW[code]
	if !ok {
		limit = maxKW[Unknown]
	}
	if *kw > limit {
		return nil
	}
	v := math.Round(*kw*10) / 10
	return &v
}

// CurrentOf says whether a connector type is AC or DC, for sources that
// do not say.
func CurrentOf(code string) string {
	switch code {
	case CCS2, CHAdeMO, BharatDC001, GBTDC:
		return "dc"
	case Type2, BharatAC001, Socket15A, Type1:
		return "ac"
	}
	return "unknown"
}
