"""ChainSight API entry point.   Run:  uvicorn app.main:app --reload --port 8000"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from core.config import ROOT, get_logger

from .routes import router
from .state import get_state

log = get_logger("app")


@asynccontextmanager
async def lifespan(_: FastAPI):
    get_state()  # fail fast if artifacts are missing
    yield


app = FastAPI(
    title="ChainSight API",
    description="Supply-chain disruption prediction and cascading-failure simulation (USAID SCMS data).",
    version="1.0.0", lifespan=lifespan,
)
app.add_middleware(CORSMiddleware, allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
                   allow_methods=["*"], allow_headers=["*"])
app.include_router(router)

# If the React app has been built, serve it from the same process (single-command demo).
# Unknown paths fall back to index.html so client-side routes (/simulator ...) survive a refresh.
dist = Path(ROOT) / "frontend" / "dist"
if dist.exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str) -> FileResponse:
        target = (dist / path).resolve()
        if path and target.is_file() and dist.resolve() in target.parents:
            return FileResponse(target)
        return FileResponse(dist / "index.html")
