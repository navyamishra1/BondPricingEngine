.PHONY: run test lint bench docker-run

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
