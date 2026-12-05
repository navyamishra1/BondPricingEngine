"""FastAPI application entrypoint for BondIQ localhost adapter and production UI serving."""

from __future__ import annotations

from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from ui.api.errors import (
    ApiAdapterError,
    api_adapter_error_handler,
    request_validation_error_handler,
)
from ui.api.routes import batch, elasticity, meta, pricing
from ui.api.serializer import CanonicalJSONResponse


def create_app() -> FastAPI:
    app = FastAPI(
        title="BondIQ API Adapter",
        version="1.0.0",
        description="Thin Decimal50 localhost presentation adapter over bond_engine and elasticity_engine.",
        default_response_class=CanonicalJSONResponse,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=[
            "http://127.0.0.1:5173",
            "http://localhost:5173",
            "http://127.0.0.1:4173",
            "http://localhost:4173",
        ],
        allow_credentials=False,
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type"],
    )

    app.add_exception_handler(ApiAdapterError, api_adapter_error_handler)  # type: ignore[arg-type]
    app.add_exception_handler(RequestValidationError, request_validation_error_handler)  # type: ignore[arg-type]

    app.include_router(meta.router)
    app.include_router(pricing.router)
    app.include_router(elasticity.router)
    app.include_router(batch.router)

    # Serve built Vite static assets in single-port production UI container if present
    dist_dir = Path(__file__).resolve().parents[1] / "web" / "dist"
    if dist_dir.is_dir():
        assets_dir = dist_dir / "assets"
        if assets_dir.is_dir():
            app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

        @app.get("/{full_path:path}", include_in_schema=False)
        def serve_spa(full_path: str, request: Request) -> FileResponse:
            if full_path.startswith("api/"):
                raise ApiAdapterError(404, "NOT_FOUND", f"API endpoint /{full_path} not found.")
            candidate = dist_dir / full_path
            if full_path and candidate.is_file():
                return FileResponse(candidate)
            return FileResponse(dist_dir / "index.html")

    return app


app = create_app()
