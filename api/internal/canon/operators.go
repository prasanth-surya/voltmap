package canon

import (
	"encoding/json"
	"fmt"
	"strings"

	"github.com/prasanth-surya/voltmap/api/data"
)

// Operator is one charging network from data/operator_aliases.json.
// Aliases are in OperatorNorm form. A host owns sites that other networks
// run chargers on: fuel retailers and power utilities. BEE lists the host
// where OCM and OSM list the network, so a host never conflicts in matching.
type Operator struct {
	Slug    string   `json:"slug"`
	Name    string   `json:"name"`
	Aliases []string `json:"aliases"`
	Host    bool     `json:"host,omitempty"`
}

func LoadOperators() ([]Operator, error) {
	raw, err := data.Files.ReadFile("operator_aliases.json")
	if err != nil {
		return nil, err
	}
	var ops []Operator
	if err := json.Unmarshal(raw, &ops); err != nil {
		return nil, fmt.Errorf("operator_aliases.json: %w", err)
	}
	return ops, nil
}

// AliasIndex maps each alias to its operator's slug.
func AliasIndex(ops []Operator) map[string]string {
	index := map[string]string{}
	for _, o := range ops {
		for _, a := range o.Aliases {
			index[a] = o.Slug
		}
	}
	return index
}

// ResolveOperator finds the operator whose alias is the longest run of
// whole words at the start of text, so "Zeon Network" resolves through the
// alias "zeon". It returns "" when no alias fits.
func ResolveOperator(text string, aliases map[string]string) string {
	words := OperatorNorm(text)
	if words == "" {
		return ""
	}
	best := ""
	for alias := range aliases {
		if len(alias) > len(best) && (words == alias || strings.HasPrefix(words, alias+" ")) {
			best = alias
		}
	}
	return aliases[best]
}
