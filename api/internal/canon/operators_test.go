package canon

import (
	"regexp"
	"testing"
)

func TestOperatorFile(t *testing.T) {
	ops, err := LoadOperators()
	if err != nil {
		t.Fatal(err)
	}
	slugRe := regexp.MustCompile(`^[a-z0-9]+(_[a-z0-9]+)*$`)
	slugs := map[string]bool{}
	aliases := map[string]string{}
	for _, o := range ops {
		if !slugRe.MatchString(o.Slug) || slugs[o.Slug] {
			t.Errorf("slug %q is malformed or repeated", o.Slug)
		}
		slugs[o.Slug] = true
		if o.Name == "" || len(o.Aliases) == 0 {
			t.Errorf("%s: needs a name and at least one alias", o.Slug)
		}
		for _, a := range o.Aliases {
			if a != OperatorNorm(a) {
				t.Errorf("%s: alias %q is not normalised, want %q", o.Slug, a, OperatorNorm(a))
			}
			if prev, ok := aliases[a]; ok {
				t.Errorf("alias %q used by %s and %s", a, prev, o.Slug)
			}
			aliases[a] = o.Slug
		}
	}
}

func TestOperatorAliasesResolveRealNames(t *testing.T) {
	ops, err := LoadOperators()
	if err != nil {
		t.Fatal(err)
	}
	index := AliasIndex(ops)
	// Operator names as Open Charge Map and OSM write them.
	cases := map[string]string{
		"Tata Power":            "tata_power",
		"Tata Power EZ Charge":  "tata_power",
		"JIO BP Pulse":          "jio_bp_pulse",
		"Jio-bp pulse":          "jio_bp_pulse",
		"Bolt.Earth":            "bolt_earth",
		"Statiq":                "statiq",
		"Zeon Charging":         "zeon",
		"eDrive BPCL":           "bpcl",
		"Charge_iN by Mahindra": "mahindra",
		"Magenta ChargeGrid":    "charge_grid",
		"Some Hotel":            "",
	}
	for text, want := range cases {
		if got := index[OperatorNorm(text)]; got != want {
			t.Errorf("%q resolves to %q, want %q", text, got, want)
		}
	}
}

func TestResolveOperator(t *testing.T) {
	aliases := map[string]string{"zeon": "zeon", "energy efficiency services limited": "eesl", "eesl": "eesl", "charge in": "mahindra"}
	cases := map[string]string{
		"Zeon":         "zeon",
		"Zeon Network": "zeon",
		"Energy Efficiency Services Limited (EESL)": "eesl",
		"Charge India Pvt":                          "", // whole words only
		"":                                          "",
	}
	for text, want := range cases {
		if got := ResolveOperator(text, aliases); got != want {
			t.Errorf("ResolveOperator(%q) = %q, want %q", text, got, want)
		}
	}
}
