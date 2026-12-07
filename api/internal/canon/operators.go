package canon

import (
	"encoding/json"
	"fmt"

	"github.com/prasanth-surya/voltmap/api/data"
)

// Operator is one charging network from data/operator_aliases.json.
// Aliases are in OperatorNorm form.
type Operator struct {
	Slug    string   `json:"slug"`
	Name    string   `json:"name"`
	Aliases []string `json:"aliases"`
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
