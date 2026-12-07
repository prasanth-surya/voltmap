package canon

// Stations further apart than this are never the same place.
const MatchRadiusM = 300

// Candidate describes a source record and a nearby station it might be.
type Candidate struct {
	DistM     float64
	NameSim   float64 // trigram similarity of the normalised names, 0 to 1
	OperatorA string  // operator slug, "" when unknown
	OperatorB string
	TypesA    []string // connector type codes
	TypesB    []string
}

// Score rates how likely a candidate is the same station, 0 to 1.
func Score(c Candidate) float64 {
	dist := 1 - min(c.DistM, MatchRadiusM)/MatchRadiusM
	return 0.45*dist + 0.25*operatorScore(c.OperatorA, c.OperatorB) +
		0.20*c.NameSim + 0.10*typeScore(c.TypesA, c.TypesB)
}

func operatorScore(a, b string) float64 {
	switch {
	case a == "" || b == "":
		return 0.5
	case a == b:
		return 1
	}
	return 0
}

// typeScore ignores "unknown" connectors: they say nothing either way.
func typeScore(a, b []string) float64 {
	known := map[string]bool{}
	for _, t := range a {
		if t != Unknown {
			known[t] = true
		}
	}
	seenB := false
	for _, t := range b {
		if t == Unknown {
			continue
		}
		seenB = true
		if known[t] {
			return 1
		}
	}
	if len(known) == 0 || !seenB {
		return 0.5
	}
	return 0
}

type Decision int

const (
	New              Decision = iota // a new station
	NewNeedsReview                   // a new station, but a person should check it is not a duplicate
	MatchNeedsReview                 // matched, but a person should check
	Match                            // matched with confidence
)

func (d Decision) String() string {
	return [...]string{"new", "new_needs_review", "match_needs_review", "match"}[d]
}

func Decide(score, distM float64) Decision {
	switch {
	case score >= 0.80 && distM < 75:
		return Match
	case score >= 0.65:
		return MatchNeedsReview
	case score >= 0.50:
		return NewNeedsReview
	}
	return New
}

// DecideCandidate decides for a record and its best candidate. Sparse
// listings, often from OSM with no name, operator or sockets, cannot score
// 0.65 however close they are; when nothing in them contradicts the
// station, closeness decides.
func DecideCandidate(c Candidate) Decision {
	d := Decide(Score(c), c.DistM)
	if d >= MatchNeedsReview || conflicts(c) {
		return d
	}
	switch {
	case c.DistM <= 15:
		return Match
	case c.DistM <= 40:
		return MatchNeedsReview
	}
	return d
}

// conflicts is true when both sides know the operator and disagree, or
// both list connectors and share none.
func conflicts(c Candidate) bool {
	if c.OperatorA != "" && c.OperatorB != "" && c.OperatorA != c.OperatorB {
		return true
	}
	return typeScore(c.TypesA, c.TypesB) == 0
}
