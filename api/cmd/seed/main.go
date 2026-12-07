// Command seed loads the reference data in api/data into the database.
// It is safe to run repeatedly: rows are upserted.
package main

import (
	"context"
	"encoding/json"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5"

	"github.com/prasanth-surya/voltmap/api/data"
	"github.com/prasanth-surya/voltmap/api/internal/canon"
	"github.com/prasanth-surya/voltmap/api/internal/config"
	"github.com/prasanth-surya/voltmap/api/internal/store"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "seed:", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	ctx := context.Background()
	pool, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	n, err := seedConnectorTypes(ctx, pool)
	if err != nil {
		return err
	}
	fmt.Printf("connector types: %d\n", n)

	if n, err = seedOperators(ctx, pool); err != nil {
		return err
	}
	fmt.Printf("operators: %d\n", n)
	return nil
}

type execer interface {
	SendBatch(ctx context.Context, b *pgx.Batch) pgx.BatchResults
}

func seedConnectorTypes(ctx context.Context, db execer) (int, error) {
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

// seedOperators upserts operators and their aliases. An alias moved to a
// different operator in the file moves in the database too.
func seedOperators(ctx context.Context, db execer) (int, error) {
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
