// Package seed loads the reference data in api/data into the database.
// Every function upserts, so running it again is safe.
package seed

import (
	"context"
	"encoding/json"
	"fmt"

	"github.com/jackc/pgx/v5"

	"github.com/prasanth-surya/voltmap/api/data"
	"github.com/prasanth-surya/voltmap/api/internal/canon"
)

// All seeds every kind of reference data.
func All(ctx context.Context, db Batcher) error {
	if _, err := ConnectorTypes(ctx, db); err != nil {
		return err
	}
	_, err := Operators(ctx, db)
	return err
}

type Batcher interface {
	SendBatch(ctx context.Context, b *pgx.Batch) pgx.BatchResults
}

func ConnectorTypes(ctx context.Context, db Batcher) (int, error) {
	raw, err := data.Files.ReadFile("connector_taxonomy.json")
	if err != nil {
		return 0, err
	}
	var rows []struct {
		Code      string `json:"code"`
		Name      string `json:"name"`
		Current   string `json:"current"`
		SortOrder int    `json:"sort_order"`
	}
	if err := json.Unmarshal(raw, &rows); err != nil {
		return 0, fmt.Errorf("connector_taxonomy.json: %w", err)
	}

	b := &pgx.Batch{}
	for _, r := range rows {
		b.Queue(`
			INSERT INTO connector_types (code, name, current, sort_order)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (code) DO UPDATE
			SET name = EXCLUDED.name, current = EXCLUDED.current, sort_order = EXCLUDED.sort_order`,
			r.Code, r.Name, r.Current, r.SortOrder)
	}
	if err := db.SendBatch(ctx, b).Close(); err != nil {
		return 0, fmt.Errorf("upsert connector types: %w", err)
	}
	return len(rows), nil
}

// Operators upserts operators and their aliases. An alias moved to a
// different operator in the file moves in the database too.
func Operators(ctx context.Context, db Batcher) (int, error) {
	ops, err := canon.LoadOperators()
	if err != nil {
		return 0, err
	}
	b := &pgx.Batch{}
	for _, o := range ops {
		b.Queue(`
			INSERT INTO operators (slug, name) VALUES ($1, $2)
			ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name`,
			o.Slug, o.Name)
		for _, a := range o.Aliases {
			b.Queue(`
				INSERT INTO operator_aliases (alias, operator_id)
				SELECT $1, id FROM operators WHERE slug = $2
				ON CONFLICT (alias) DO UPDATE SET operator_id = EXCLUDED.operator_id`,
				a, o.Slug)
		}
	}
	if err := db.SendBatch(ctx, b).Close(); err != nil {
		return 0, fmt.Errorf("upsert operators: %w", err)
	}
	return len(ops), nil
}
