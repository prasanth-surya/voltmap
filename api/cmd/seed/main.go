// Command seed loads the reference data in api/data into the database.
// It is safe to run repeatedly: rows are upserted.
package main

import (
	"context"
	"fmt"
	"os"

	"github.com/prasanth-surya/voltmap/api/internal/config"
	"github.com/prasanth-surya/voltmap/api/internal/seed"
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

	n, err := seed.ConnectorTypes(ctx, pool)
	if err != nil {
		return err
	}
	fmt.Printf("connector types: %d\n", n)

	if n, err = seed.Operators(ctx, pool); err != nil {
		return err
	}
	fmt.Printf("operators: %d\n", n)
	return nil
}
