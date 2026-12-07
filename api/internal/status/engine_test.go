package status

import (
	"math"
	"testing"
	"time"
)

var now = time.Date(2026, 12, 7, 12, 0, 0, 0, time.UTC)

func daysAgo(d float64) time.Time { return now.Add(-time.Duration(d * 24 * float64(time.Hour))) }

func TestEvaluate(t *testing.T) {
	cases := []struct {
		name      string
		signals   []Signal
		summary   string
		lastKnown string
		minConf   float64
		maxConf   float64
	}{
		{"nothing known", nil, Unknown, "", 0, 0},
		{"verified working 12 days ago",
			[]Signal{{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(12)}},
			LikelyWorking, Working, 0.9, 1},
		{"verified working 10 months ago is no longer enough",
			[]Signal{{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(300)}},
			Unknown, Working, 0, 0.4},
		{"a listing alone is never a confirmation, however fresh",
			[]Signal{{Kind: KindListing, Status: Working, Source: "osm", ObservedAt: daysAgo(1)}},
			Unknown, Working, 0, 0.39},
		{"an official listing from 14 months ago",
			[]Signal{{Kind: KindListing, Status: Working, Source: "bee", ObservedAt: daysAgo(407)}},
			Unknown, Working, 0, 0.4},
		{"a recent failed charge outweighs an old verification",
			[]Signal{
				{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(200)},
				{Kind: KindCheckin, Status: Broken, Source: "ocm", ObservedAt: daysAgo(10)},
			},
			LikelyBroken, Broken, 0.5, 1},
		{"evidence that cancels out",
			[]Signal{
				{Kind: KindCheckin, Status: Working, Source: "ocm", ObservedAt: daysAgo(5)},
				{Kind: KindCheckin, Status: Broken, Source: "ocm", ObservedAt: daysAgo(6)},
			},
			Unknown, Working, 0, 0.1},
		{"kinds the engine does not know are ignored",
			[]Signal{{Kind: "rumour", Status: Broken, Source: "x", ObservedAt: daysAgo(1)}},
			Unknown, "", 0, 0},
		{"a fresh listing does not prop up an old confirmation",
			[]Signal{
				{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(200)},
				{Kind: KindListing, Status: Working, Source: "osm", ObservedAt: daysAgo(1)},
			},
			Unknown, Working, 0, 0.39},
		{"one driver's report is not enough on its own",
			[]Signal{{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: now.Add(-time.Hour)}},
			Unknown, Working, 0.3, 0.39},
		{"one driver's report and a listing are still one report",
			[]Signal{
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: now.Add(-time.Hour)},
				{Kind: KindListing, Status: Working, Source: "osm", ObservedAt: daysAgo(2)},
			},
			Unknown, Working, 0.3, 0.39},
		{"two drivers this week confirm it",
			[]Signal{
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: daysAgo(6)},
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: daysAgo(1)},
			},
			LikelyWorking, Working, 0.4, 1},
		{"two drivers three weeks ago no longer do",
			[]Signal{
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: daysAgo(21)},
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: daysAgo(22)},
			},
			Unknown, Working, 0, 0.39},
		{"two drivers who could not charge",
			[]Signal{
				{Kind: KindReport, Status: Broken, Source: "driver", ObservedAt: daysAgo(3)},
				{Kind: KindReport, Status: Broken, Source: "driver", ObservedAt: now.Add(-2 * time.Hour)},
			},
			LikelyBroken, Broken, 0.4, 1},
		{"a driver's report backs up an older confirmation",
			[]Signal{
				{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(150)},
				{Kind: KindReport, Status: Working, Source: "driver", ObservedAt: daysAgo(1)},
			},
			LikelyWorking, Working, 0.4, 1},
		{"a timestamp in the future counts as now",
			[]Signal{{Kind: KindCheckin, Status: Working, Source: "ocm", ObservedAt: now.Add(48 * time.Hour)}},
			LikelyWorking, Working, 0.9, 1},
	}
	for _, c := range cases {
		got := Evaluate(c.signals, now)
		if got.Summary != c.summary || got.LastKnown != c.lastKnown {
			t.Errorf("%s: summary %q last known %q, want %q and %q", c.name, got.Summary, got.LastKnown, c.summary, c.lastKnown)
		}
		if got.Confidence < c.minConf || got.Confidence > c.maxConf || math.IsNaN(got.Confidence) {
			t.Errorf("%s: confidence %.3f, want %.2f to %.2f", c.name, got.Confidence, c.minConf, c.maxConf)
		}
	}
}

func TestEvaluateReportsNewestSignal(t *testing.T) {
	got := Evaluate([]Signal{
		{Kind: KindListing, Status: Working, Source: "bee", ObservedAt: daysAgo(400)},
		{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(30)},
	}, now)
	if got.LastSource != "ocm" || got.LastSignalAt == nil || !got.LastSignalAt.Equal(daysAgo(30)) || got.SignalCount != 2 {
		t.Errorf("newest = %q at %v, count %d", got.LastSource, got.LastSignalAt, got.SignalCount)
	}
}

func TestEvaluateLastConfirmed(t *testing.T) {
	got := Evaluate([]Signal{
		{Kind: KindListing, Status: Working, Source: "bee", ObservedAt: daysAgo(10)},
		{Kind: KindVerified, Status: Working, Source: "ocm", ObservedAt: daysAgo(200)},
		{Kind: KindCheckin, Status: Working, Source: "ocm", ObservedAt: daysAgo(90)},
		{Kind: KindReport, Status: Broken, Source: "driver", ObservedAt: daysAgo(2)},
	}, now)
	// A listing is not a confirmation, and a failure is not one that it works.
	if got.LastConfirmedAt == nil || !got.LastConfirmedAt.Equal(daysAgo(90)) {
		t.Errorf("last confirmed %v, want the check-in 90 days ago", got.LastConfirmedAt)
	}
	if got := Evaluate([]Signal{{Kind: KindListing, Status: Working, Source: "bee", ObservedAt: daysAgo(10)}}, now); got.LastConfirmedAt != nil {
		t.Errorf("a listing alone gave last confirmed %v", got.LastConfirmedAt)
	}
}
