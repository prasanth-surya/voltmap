-include .env
export

COMPOSE_DEV := docker compose -f deploy/compose.dev.yml

.PHONY: db db-down db-shell api web test migrate migrate-down migrate-status migrate-new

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

migrate:
	cd api && go run ./cmd/migrate up

migrate-down:
	cd api && go run ./cmd/migrate down

migrate-status:
	cd api && go run ./cmd/migrate status

migrate-new:
	cd api && go run ./cmd/migrate new $(NAME)
