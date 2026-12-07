// Package status decides whether a station is working from the evidence
// about it. The engine is pure: signals in, a summary out.
package status

import (
	"math"
	"time"
)

// Signal statuses.
const (
	Working = "working"
	Broken  = "broken"
)

// Signal kinds, from the most direct evidence to the least.
const (
	KindReport   = "report"   // a driver at the station, through Voltmap
	KindCheckin  = "checkin"  // a driver's check-in on a source, e.g. OCM "charged successfully"
	KindVerified = "verified" // a source confirmed the station's state on a date
	KindListing  = "listing"  // a source lists the station, e.g. BEE's official list
)

// Station summaries.
const (
	LikelyWorking = "likely_working"
	LikelyBroken  = "likely_broken"
	Unknown       = "unknown"
)

// Each kind's starting weight and how fast it fades (the time constant of
// an exponential decay).
//
// Reports are anonymous, so one is worth 0.36 confidence on its own, under
// the 0.4 a summary needs; two from different devices are worth 0.72 and
// stay above 0.4 for about twelve days. A listing weighs nothing: being on
// a list, or a mapper editing a node, says nothing about whether the
// charger works. It still counts as the newest evidence when it is.
var kinds = map[string]struct {
	weight float64
	tau    time.Duration
}{
	KindReport:   {0.18, 21 * day},
	KindCheckin:  {0.6, 60 * day},
	KindVerified: {0.5, 120 * day},
	KindListing:  {0, 240 * day},
}

const (
	day = 24 * time.Hour
	// Below this much decayed weight there is too little evidence to say.
	minWeight = 0.1
	// Decayed weight that counts as full strength.
	fullWeight = 0.5
	// Confidence a summary needs before it is more than unknown.
	minConfidence = 0.4
)

type Signal struct {
	Kind       string
	Status     string // working or broken
	Source     string
	ObservedAt time.Time
}

type Summary struct {
	Summary      string
	Confidence   float64 // 0 to 1
	LastKnown    string  // status of the newest signal, "" without any
	LastSignalAt *time.Time
	LastSource   string
	SignalCount  int
	// When someone last saw it work: a driver, a check-in or a source's
	// verification. Listings don't count.
	LastConfirmedAt *time.Time
}

// Evaluate weighs each signal by its kind and age. Confidence is the
// margin between working and broken over all the weight, scaled down when
// there is little weight left, so conflicting evidence reads as unknown.
func Evaluate(signals []Signal, now time.Time) Summary {
	var out Summary
	score := map[string]float64{}
	for _, s := range signals {
		k, ok := kinds[s.Kind]
		if !ok || (s.Status != Working && s.Status != Broken) {
			continue
		}
		out.SignalCount++
		age := max(now.Sub(s.ObservedAt), 0)
		score[s.Status] += k.weight * math.Exp(-float64(age)/float64(k.tau))
		if out.LastSignalAt == nil || s.ObservedAt.After(*out.LastSignalAt) {
			at := s.ObservedAt
			out.LastSignalAt, out.LastKnown, out.LastSource = &at, s.Status, s.Source
		}
		if s.Status == Working && s.Kind != KindListing && (out.LastConfirmedAt == nil || s.ObservedAt.After(*out.LastConfirmedAt)) {
			at := s.ObservedAt
			out.LastConfirmedAt = &at
		}
	}

	out.Summary = Unknown
	total := score[Working] + score[Broken]
	if total < minWeight {
		return out
	}
	lead, margin := Working, score[Working]-score[Broken]
	if margin < 0 {
		lead, margin = Broken, -margin
	}
	out.Confidence = margin / total * math.Min(1, total/fullWeight)
	if out.Confidence >= minConfidence {
		out.Summary = LikelyWorking
		if lead == Broken {
			out.Summary = LikelyBroken
		}
	}
	return out
}
