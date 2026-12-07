package canon

import (
	"math"
	"testing"
)

func TestScore(t *testing.T) {
	cases := []struct {
		name string
		c    Candidate
		want float64
	}{
		{"same place, same everything",
			Candidate{DistM: 0, NameSim: 1, OperatorA: "statiq", OperatorB: "statiq", TypesA: []string{CCS2}, TypesB: []string{CCS2, Type2}}, 1},
		{"50 m away, operators unknown",
			Candidate{DistM: 50, NameSim: 0.6, TypesA: []string{CCS2}, TypesB: []string{CCS2}}, 0.375 + 0.125 + 0.12 + 0.1},
		{"different operators next door",
			Candidate{DistM: 20, NameSim: 0.3, OperatorA: "statiq", OperatorB: "zeon", TypesA: []string{CCS2}, TypesB: []string{Type2}}, 0.42 + 0 + 0.06 + 0},
		{"no connectors on one side",
			Candidate{DistM: 300, NameSim: 0, TypesA: nil, TypesB: []string{CCS2}}, 0 + 0.125 + 0 + 0.05},
		{"unknown connectors count as none",
			Candidate{DistM: 300, TypesA: []string{Unknown}, TypesB: []string{CCS2}}, 0.125 + 0.05},
		{"beyond 300 m scores like 300 m",
			Candidate{DistM: 900, TypesA: []string{CCS2}, TypesB: []string{CCS2}}, 0.125 + 0.1},
	}
	for _, c := range cases {
		if got := Score(c.c); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("%s: Score = %.4f, want %.4f", c.name, got, c.want)
		}
	}
}

func TestDecide(t *testing.T) {
	cases := []struct {
		score, dist float64
		want        Decision
	}{
		{0.95, 10, Match},
		{0.80, 74, Match},
		{0.83, 100, MatchNeedsReview}, // high score but too far for an automatic match
		{0.65, 10, MatchNeedsReview},
		{0.64, 10, NewNeedsReview},
		{0.50, 10, NewNeedsReview},
		{0.49, 10, New},
	}
	for _, c := range cases {
		if got := Decide(c.score, c.dist); got != c.want {
			t.Errorf("Decide(%v, %v) = %v, want %v", c.score, c.dist, got, c.want)
		}
	}
}
