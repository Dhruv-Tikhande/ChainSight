"""Pydantic request/response models (validation + auto-generated API docs)."""
from __future__ import annotations

from pydantic import BaseModel, Field


class SimulationRequest(BaseModel):
    node_id: str = Field(..., examples=["V:SCMS from RDC"], description="Node to fail (S:/V:/R:/C: prefix)")
    theta: float = Field(0.5, ge=0.05, le=1.0, description="Share of inbound value a node must lose to fail")
    surge: float = Field(0.5, ge=0.0, le=1.0, description="Fraction of lane volume alternatives can absorb")


class MonteCarloRequest(BaseModel):
    trials: int = Field(500, ge=50, le=3000)
    stress: float = Field(1.0, ge=0.1, le=6.0, description="Multiplier on node failure probabilities")
    theta: float = Field(0.5, ge=0.05, le=1.0)


class PredictRequest(BaseModel):
    country: str
    vendor: str
    site: str
    fulfill_via: str = "Direct Drop"
    shipment_mode: str = "Air"
    product_group: str = "ARV"
    inco_term: str | None = "EXW"
    quantity: float = Field(..., gt=0)
    value: float = Field(..., ge=0)
    weight_kg: float | None = Field(None, ge=0)
    scheduled_date: str = Field(..., examples=["2015-06-15"])
    lead_time_days: float | None = Field(None, ge=0, le=900)
