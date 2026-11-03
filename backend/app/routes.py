"""All HTTP endpoints, grouped by page."""
from __future__ import annotations

import io
from typing import Any

import pandas as pd
from fastapi import APIRouter, File, HTTPException, Query, UploadFile
from fastapi.responses import Response

from core.config import (BASE_FAILURE_SCALE, DEFAULT_CASCADE_THRESHOLD, DEFAULT_SURGE_CAPACITY,
                         LATE_THRESHOLD_DAYS)
from core.network import json_safe
from core.predictor import INPUT_FIELDS

from . import analytics as an
from .schemas import MonteCarloRequest, PredictRequest, SimulationRequest
from .state import get_state

router = APIRouter(prefix="/api")


def _filtered(country, product_group, mode, year_from, year_to) -> pd.DataFrame:
    df = an.apply_filters(get_state().df, country, product_group, mode, year_from, year_to)
    return df


FilterQ = dict(country=Query(None, description="Pipe-separated list"),
               product_group=Query(None), mode=Query(None),
               year_from=Query(None), year_to=Query(None))


@router.get("/health", tags=["system"])
def health() -> dict[str, Any]:
    s = get_state()
    return {"status": "ok", "shipments": len(s.df), "nodes": len(s.net.nodes), "model": s.predictor.model_name}


@router.get("/options", tags=["meta"])
def options() -> dict[str, Any]:
    return json_safe(get_state().options())


# ------------------------------------------------------------------ dashboard
@router.get("/dashboard", tags=["dashboard"])
def dashboard(country: str | None = None, product_group: str | None = None, mode: str | None = None,
              year_from: int | None = None, year_to: int | None = None) -> dict[str, Any]:
    s = get_state()
    df = _filtered(country, product_group, mode, year_from, year_to)
    return json_safe(an.dashboard(df, s.predictor.threshold))


@router.get("/analytics/delay-by/{dim}", tags=["analytics"])
def delay_by(dim: str, min_n: int = 30, top: int = 25, country: str | None = None,
             product_group: str | None = None, mode: str | None = None,
             year_from: int | None = None, year_to: int | None = None) -> list[dict[str, Any]]:
    if dim not in an.DIMENSIONS:
        raise HTTPException(404, f"Unknown dimension. Choose from {list(an.DIMENSIONS)}")
    df = _filtered(country, product_group, mode, year_from, year_to)
    return json_safe(an.delay_by(df, dim, min_n, top))


@router.get("/analytics/heatmap", tags=["analytics"])
def heatmap(rows: str = "vendor", cols: str = "country", product_group: str | None = None,
            mode: str | None = None) -> dict[str, Any]:
    for k in (rows, cols):
        if k not in an.DIMENSIONS:
            raise HTTPException(404, f"Unknown dimension {k}")
    df = _filtered(None, product_group, mode, None, None)
    return json_safe(an.heatmap(df, rows, cols))


@router.get("/analytics/distribution", tags=["analytics"])
def distribution(country: str | None = None, product_group: str | None = None,
                 mode: str | None = None) -> dict[str, Any]:
    return json_safe(an.distribution(_filtered(country, product_group, mode, None, None)))


@router.get("/analytics/correlation", tags=["analytics"])
def correlation() -> dict[str, Any]:
    return json_safe(an.correlation(get_state().df))


@router.get("/analytics/seasonality", tags=["analytics"])
def seasonality() -> dict[str, Any]:
    return json_safe(an.seasonality(get_state().df))


# -------------------------------------------------------------------- network
@router.get("/network", tags=["network"])
def network() -> dict[str, Any]:
    return get_state().graph


@router.get("/network/critical", tags=["network"])
def critical(top: int = 15) -> list[dict[str, Any]]:
    n = get_state().net.nodes.sort_values("criticality", ascending=False).head(top)
    cols = ["id", "label", "tier", "tier_name", "value", "degree", "betweenness", "pagerank",
            "articulation", "impact_pct", "cascade_size", "cascade_depth", "criticality", "risk", "community"]
    return json_safe(n[cols].to_dict("records"))


@router.get("/network/dependency", tags=["network"])
def dependency() -> list[dict[str, Any]]:
    return json_safe(get_state().net.country_dependency())


@router.post("/simulate", tags=["simulation"])
def simulate(req: SimulationRequest) -> dict[str, Any]:
    eng = get_state().net.engine
    if req.node_id not in eng.id_to_idx:
        raise HTTPException(404, f"Unknown node '{req.node_id}'")
    return json_safe(eng.simulate(req.node_id, req.theta, req.surge))


@router.post("/simulate/monte-carlo", tags=["simulation"])
def monte_carlo(req: MonteCarloRequest) -> dict[str, Any]:
    return json_safe(get_state().net.engine.monte_carlo(req.trials, req.stress, req.theta))


@router.get("/simulate/defaults", tags=["simulation"])
def sim_defaults() -> dict[str, Any]:
    return {"theta": DEFAULT_CASCADE_THRESHOLD, "surge": DEFAULT_SURGE_CAPACITY,
            "base_failure_scale": BASE_FAILURE_SCALE}


# ----------------------------------------------------------------- prediction
@router.post("/predict", tags=["prediction"])
def predict(req: PredictRequest) -> dict[str, Any]:
    s = get_state()
    row = req.model_dump()
    opts = s.options()
    warnings = [f"'{row[k]}' was not seen in the training data" for k, o in
                [("country", "countries"), ("vendor", "vendors"), ("site", "sites")] if row[k] not in opts[o]]
    try:
        res = s.predictor.predict_one(row)
    except Exception as exc:  # surface bad input as a 422 instead of a 500
        raise HTTPException(422, f"Could not score this shipment: {exc}") from exc
    res["warnings"] = warnings
    return json_safe(res)


@router.get("/predict/template", tags=["prediction"])
def template() -> Response:
    ex = pd.DataFrame([{"country": "Nigeria", "vendor": "Aurobindo Pharma Limited",
                        "site": "Aurobindo Unit III, India", "fulfill_via": "Direct Drop",
                        "shipment_mode": "Air", "product_group": "ARV", "inco_term": "EXW",
                        "quantity": 20000, "value": 50000, "weight_kg": 1500,
                        "scheduled_date": "2015-06-15", "lead_time_days": 60}])[INPUT_FIELDS]
    return Response(ex.to_csv(index=False), media_type="text/csv",
                    headers={"Content-Disposition": "attachment; filename=chainsight_batch_template.csv"})


@router.post("/predict/batch", tags=["prediction"])
async def predict_batch(file: UploadFile = File(...)) -> dict[str, Any]:
    raw = await file.read()
    try:
        df = pd.read_csv(io.BytesIO(raw))
    except Exception as exc:
        raise HTTPException(400, f"Could not read CSV: {exc}") from exc
    missing = [c for c in ["country", "vendor", "site", "quantity", "value", "scheduled_date"] if c not in df]
    if missing:
        raise HTTPException(422, f"Missing required columns: {missing}")
    if len(df) > 5000:
        raise HTTPException(413, "Please upload at most 5,000 rows")
    out = get_state().predictor.predict_batch(df)
    summary = out["risk_band"].value_counts().to_dict()
    return json_safe({"rows": out.head(500).to_dict("records"), "total": int(len(out)),
                      "summary": summary, "flagged": int(out["flag_late"].sum())})


# --------------------------------------------------------------------- models
@router.get("/models", tags=["models"])
def models() -> dict[str, Any]:
    return get_state().metrics


# ------------------------------------------------------------------- insights
@router.get("/insights", tags=["insights"])
def insights() -> dict[str, Any]:
    return get_state().insights


@router.get("/methodology", tags=["insights"])
def methodology() -> dict[str, Any]:
    s = get_state()
    return {
        "quality": s.quality,
        "label": f"Late = delivered more than {LATE_THRESHOLD_DAYS} days after the scheduled delivery date",
        "split": s.metrics["split"],
        "cascade": {"theta": DEFAULT_CASCADE_THRESHOLD, "surge": DEFAULT_SURGE_CAPACITY,
                    "base_failure_scale": BASE_FAILURE_SCALE},
        "graph": s.graph["stats"],
        "features": s.metrics["features"],
    }
