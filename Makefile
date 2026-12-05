.PHONY: run test lint bench docker-run ui-install ui-dev ui-build ui-test ui-e2e

run:
	uv run --frozen lint-imports && uv run --frozen pytest -q && uv run --frozen --no-sync bond-engine && uv run --frozen --no-sync python -m elasticity_engine

test:
	uv run --frozen pytest -v --cov=bond_engine --cov=elasticity_engine --cov-report=term-missing

lint:
	uv run --frozen lint-imports

bench:
	uv run --frozen --no-sync bond-engine

docker-run:
	docker build -t yubi-bond-engine . && docker run --rm --network=none yubi-bond-engine

ui-install:
	uv sync --frozen --extra ui && cd ui/web && npm ci

ui-dev:
	uv run --frozen --no-sync uvicorn ui.api.app:app --host 127.0.0.1 --port 8000 & cd ui/web && npm run dev

ui-build:
	cd ui/web && npm run build

ui-test:
	uv run --frozen --no-sync pytest -v ui/api/tests && cd ui/web && npm run test

ui-e2e:
	cd ui/web && npm run test:e2e
