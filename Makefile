-include .env
export

COMPOSE_DEV := docker compose -f deploy/compose.dev.yml
COMPOSE_FULL := docker compose --env-file .env -f deploy/compose.yml -f deploy/compose.local.yml

.PHONY: db db-down db-shell api web test up down seed import rebuild migrate migrate-down migrate-status migrate-new

db:
	$(COMPOSE_DEV) up -d --wait

db-down:
	$(COMPOSE_DEV) down

db-shell:
	$(COMPOSE_DEV) exec db psql -U voltmap voltmap

api:
	cd api && go run ./cmd/api

web:
	cd web && pnpm dev

test:
	cd api && go test ./...

seed:
	cd api && go run ./cmd/seed

# make import SRC=ocm|osm [FULL=1], or SRC=bee FILE=/path/to/stations.json
SRC ?= ocm
import:
	cd api && go run ./cmd/import -source $(SRC) $(if $(FULL),-full) $(if $(FILE),-file $(abspath $(FILE)))

rebuild:
	cd api && go run ./cmd/import -rebuild

migrate:
	cd api && go run ./cmd/migrate up

migrate-down:
	cd api && go run ./cmd/migrate down

migrate-status:
	cd api && go run ./cmd/migrate status

migrate-new:
	cd api && go run ./cmd/migrate new $(NAME)

up:
	$(COMPOSE_FULL) up -d --build --wait

down:
	$(COMPOSE_FULL) down
