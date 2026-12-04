-include .env
export

COMPOSE_DEV := docker compose -f deploy/compose.dev.yml

.PHONY: db db-down db-shell api test

db:
	$(COMPOSE_DEV) up -d --wait

db-down:
	$(COMPOSE_DEV) down

db-shell:
	$(COMPOSE_DEV) exec db psql -U voltmap voltmap

api:
	cd api && go run ./cmd/api

test:
	cd api && go test ./...
