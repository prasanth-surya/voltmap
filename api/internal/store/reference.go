package store

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type ConnectorType struct {
	Code    string `json:"code"`
	Name    string `json:"name"`
	Current string `json:"current"`
}

func (s *Store) ConnectorTypes(ctx context.Context) ([]ConnectorType, error) {
	rows, err := s.db.Query(ctx, `SELECT code, name, current FROM connector_types ORDER BY sort_order`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[ConnectorType])
}

type Operator struct {
	Slug     string `json:"slug"`
	Name     string `json:"name"`
	Stations int    `json:"stations"` // active stations
}

// Operators lists every operator, the largest networks first.
func (s *Store) Operators(ctx context.Context) ([]Operator, error) {
	rows, err := s.db.Query(ctx, `
		SELECT o.slug, o.name, count(s.id)::int
		FROM operators o
		LEFT JOIN stations s ON s.operator_id = o.id AND s.merged_into IS NULL AND s.is_active
		GROUP BY o.id
		ORDER BY 3 DESC, o.name`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[Operator])
}
