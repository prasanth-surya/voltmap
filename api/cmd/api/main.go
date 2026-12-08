package main

import (
	"context"
	"crypto/rand"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jackc/pgx/v5/stdlib"
	"github.com/rs/zerolog"

	"github.com/prasanth-surya/voltmap/api/internal/config"
	"github.com/prasanth-surya/voltmap/api/internal/httpapi"
	"github.com/prasanth-surya/voltmap/api/internal/logging"
	"github.com/prasanth-surya/voltmap/api/internal/reports"
	"github.com/prasanth-surya/voltmap/api/internal/status"
	"github.com/prasanth-surya/voltmap/api/internal/store"
	"github.com/prasanth-surya/voltmap/api/internal/vehicles"
	"github.com/prasanth-surya/voltmap/api/migrations"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run() error {
	migrate := flag.Bool("migrate", false, "apply database migrations before serving")
	flag.Parse()

	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logging.New(cfg.Env, cfg.LogLevel)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	pool, err := store.Open(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()

	if *migrate {
		if err := applyMigrations(ctx, log, pool); err != nil {
			return err
		}
	}

	secret := cfg.ReportSecret
	if len(secret) == 0 {
		secret = make([]byte, 32)
		_, _ = rand.Read(secret)
		log.Warn().Msg("REPORT_SECRET is not set; a device's reports are linked only until the API restarts")
	}
	rep := reports.New(pool, secret, reports.DefaultLimits)
	cars, err := vehicles.Shipped()
	if err != nil {
		return err
	}

	srv := &http.Server{
		Addr: cfg.HTTPAddr,
		Handler: httpapi.NewRouter(httpapi.Deps{
			Log: log, DB: pool, Store: store.New(pool), Reports: rep, Vehicles: cars, TrustProxy: cfg.TrustProxy,
		}),
		ReadHeaderTimeout: 10 * time.Second,
	}
	go maintain(ctx, log, pool, rep)

	serveErr := make(chan error, 1)
	go func() {
		log.Info().Str("addr", cfg.HTTPAddr).Msg("listening")
		if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
			serveErr <- err
		}
	}()

	select {
	case err := <-serveErr:
		return err
	case <-ctx.Done():
	}

	log.Info().Msg("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return srv.Shutdown(shutdownCtx)
}

// maintain recomputes every station's status each hour, because evidence
// fades even when nothing new arrives, and forgets old report networks.
// The first run is a minute after start, so a deploy does not reset the
// clock for long.
func maintain(ctx context.Context, log zerolog.Logger, pool *pgxpool.Pool, rep *reports.Service) {
	wait := time.Minute
	for {
		select {
		case <-ctx.Done():
			return
		case <-time.After(wait):
		}
		wait = time.Hour

		now := time.Now()
		res, err := status.Sweep(ctx, pool, now)
		if err != nil {
			log.Error().Err(err).Msg("status sweep failed")
		} else {
			log.Info().Int("stations", res.Stations).Int("changed", res.Changed).
				Dur("took", time.Since(now)).Msg("status sweep")
		}
		if n, err := rep.Purge(ctx, now); err != nil {
			log.Error().Err(err).Msg("report purge failed")
		} else if n > 0 {
			log.Info().Int64("reports", n).Msg("forgot report networks")
		}
	}
}

func applyMigrations(ctx context.Context, log zerolog.Logger, pool *pgxpool.Pool) error {
	db := stdlib.OpenDBFromPool(pool) // closing db leaves the pool open
	defer db.Close()

	p, err := migrations.NewProvider(db)
	if err != nil {
		return err
	}
	results, err := p.Up(ctx)
	for _, r := range results {
		log.Info().Str("migration", r.Source.Path).Dur("took", r.Duration).Msg("applied")
	}
	if err != nil {
		return fmt.Errorf("migrations: %w", err)
	}
	return nil
}
