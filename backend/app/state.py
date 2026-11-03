"""Application state: loaded once at start-up and shared by all routers."""
from __future__ import annotations

import json
from typing import Any

import pandas as pd

from core.config import ARTIFACTS, CLEAN_CSV, get_logger
from core.insights import build_insights
from core.network import SupplyNetwork, json_safe
from core.predictor import DelayPredictor

log = get_logger("app.state")


class AppState:
    def __init__(self) -> None:
        if not CLEAN_CSV.exists() or not (ARTIFACTS / "model.joblib").exists():
            raise RuntimeError("Artifacts missing - run `python scripts/run_pipeline.py` first.")
        self.df = pd.read_csv(CLEAN_CSV, parse_dates=["scheduled_date", "delivered_date", "po_sent_date"])
        self.metrics: dict[str, Any] = json.loads((ARTIFACTS / "metrics.json").read_text())
        self.quality: dict[str, Any] = json.loads((ARTIFACTS / "data_quality.json").read_text())
        self.predictor = DelayPredictor()
        self.net = SupplyNetwork(self.df)
        self.graph = self.net.export()
        mc = self.net.engine.monte_carlo(500, 1.0)
        self.insights = json_safe(build_insights(self.df, self.net, self.metrics, mc))
        log.info("State ready: %s shipments, %s nodes", len(self.df), len(self.net.nodes))

    def options(self) -> dict[str, Any]:
        d = self.df
        vs = d.groupby("vendor")
        return {
            "countries": sorted(d["country"].unique()),
            "vendors": sorted(d["vendor"].unique()),
            "sites": sorted(d["site"].unique()),
            "product_groups": sorted(d["product_group"].unique()),
            "inco_terms": sorted(t for t in d["inco_term"].unique() if t != "N/A - From RDC"),
            "shipment_modes": sorted(m for m in d["shipment_mode"].unique() if m != "Unknown"),
            "fulfill_via": sorted(d["fulfill_via"].unique()),
            "years": [int(d["year"].min()), int(d["year"].max())],
            "vendor_sites": {k: sorted(g["site"].unique()) for k, g in vs},
            "vendor_product_groups": {k: sorted(g["product_group"].unique()) for k, g in vs},
            "vendor_fulfill": {k: sorted(g["fulfill_via"].unique()) for k, g in vs},
            "median_value": {k: float(g["value"].median()) for k, g in d.groupby("product_group")},
            "median_quantity": {k: float(g["quantity"].median()) for k, g in d.groupby("product_group")},
        }


_state: AppState | None = None


def get_state() -> AppState:
    global _state
    if _state is None:
        _state = AppState()
    return _state
