"""Unit + API tests.  Run from backend/:  pytest -q   (needs `python scripts/run_pipeline.py` first)."""
import numpy as np
import pandas as pd
import pytest
from fastapi.testclient import TestClient

from app.main import app
from core.cascade import CascadeEngine
from core.features import add_history_features


# ------------------------------------------------------------- tiny toy network
@pytest.fixture()
def toy_engine():
    """site A -> vendor V1 -> channel R1 -> country C1 (100%); site B -> V2 -> R1 -> C2."""
    nodes = pd.DataFrame([
        dict(id="S:A", label="A", tier=0, value=60.0, risk=0.1, iso3=None),
        dict(id="S:B", label="B", tier=0, value=40.0, risk=0.1, iso3=None),
        dict(id="V:1", label="V1", tier=1, value=60.0, risk=0.1, iso3=None),
        dict(id="V:2", label="V2", tier=1, value=40.0, risk=0.1, iso3=None),
        dict(id="R:1", label="R1", tier=2, value=100.0, risk=0.1, iso3=None),
        dict(id="C:1", label="C1", tier=3, value=60.0, risk=0.0, iso3="AAA"),
        dict(id="C:2", label="C2", tier=3, value=40.0, risk=0.0, iso3="BBB"),
    ])
    edges = pd.DataFrame([(0, 2, 60), (1, 3, 40), (2, 4, 60), (3, 4, 40), (4, 5, 60), (4, 6, 40)],
                         columns=["source_idx", "target_idx", "flow"])
    ship = pd.DataFrame([
        dict(s_idx=0, v_idx=2, r_idx=4, c_idx=5, flow=60.0, product_group="ARV", vendor_name="V1",
             country_name="C1", is_late=0),
        dict(s_idx=1, v_idx=3, r_idx=4, c_idx=6, flow=40.0, product_group="ARV", vendor_name="V2",
             country_name="C2", is_late=1),
    ])
    return CascadeEngine(ship, nodes, edges)


def test_cascade_propagates_by_threshold(toy_engine):
    r = toy_engine.simulate("S:A", theta=0.5)
    # A fails -> V1 loses 100% -> R1 loses 60% (>=0.5) -> both countries starve
    assert r["summary"]["nodes_failed"] == 5  # S:A, V:1, R:1, C:1, C:2
    assert r["summary"]["disruption_pct"] == pytest.approx(1.0)
    assert r["summary"]["depth"] == 3


def test_higher_threshold_stops_cascade(toy_engine):
    r = toy_engine.simulate("S:A", theta=0.7)
    # R1 only loses 60% < 70% so it survives and just degrades
    assert r["node_status"]["R:1"]["status"] == "degraded"
    assert r["summary"]["value_lost"] == pytest.approx(60.0)


def test_failed_country_has_no_downstream(toy_engine):
    r = toy_engine.simulate("C:2", theta=0.5)
    assert r["summary"]["nodes_failed"] == 1
    assert r["summary"]["value_lost"] == pytest.approx(40.0)
    assert r["recovery"]["recoverable_value"] == 0.0


def test_monte_carlo_bounds(toy_engine):
    mc = toy_engine.monte_carlo(trials=100, stress=1.0)
    assert 0 <= mc["mean_loss_pct"] <= 1


def test_history_features_exclude_self_and_future():
    d = pd.DataFrame({
        "vendor": ["a"] * 4, "site": ["s"] * 4, "country": ["c"] * 4, "channel": ["x"] * 4,
        "scheduled_date": pd.to_datetime(["2010-01-10", "2010-02-10", "2010-03-10", "2010-04-10"]),
        "delivered_date": pd.to_datetime(["2010-01-20", "2010-02-05", "2010-03-10", "2010-04-20"]),
        "is_late": [1, 0, 0, 1],
    })
    h = add_history_features(d)
    # first shipment has no history at all -> pure prior
    assert h.loc[0, "hist_n_vendor"] == 0
    # the 4th shipment can see shipment 1 (late, delivered Jan 20) and 2, 3 -> n=3
    assert np.expm1(h.loc[3, "hist_n_vendor"]) == pytest.approx(3)


# ------------------------------------------------------------------------ API
@pytest.fixture(scope="module")
def client():
    with TestClient(app) as c:
        yield c


def test_health_and_network(client):
    assert client.get("/api/health").json()["status"] == "ok"
    net = client.get("/api/network").json()
    assert net["stats"]["nodes"] == len(net["nodes"])
    ids = {n["id"] for n in net["nodes"]}
    assert all(e["source"] in ids and e["target"] in ids for e in net["edges"])


def test_simulate_validation(client):
    assert client.post("/api/simulate", json={"node_id": "nope"}).status_code == 404
    assert client.post("/api/simulate", json={"node_id": "V:SCMS from RDC", "theta": 9}).status_code == 422
    r = client.post("/api/simulate", json={"node_id": "V:SCMS from RDC"}).json()
    assert 0 < r["summary"]["disruption_pct"] <= 1


def test_predict_returns_explanations(client):
    body = {"country": "Nigeria", "vendor": "Aurobindo Pharma Limited", "site": "Aurobindo Unit III, India",
            "quantity": 20000, "value": 50000, "scheduled_date": "2015-06-15"}
    r = client.post("/api/predict", json=body)
    assert r.status_code == 200
    j = r.json()
    assert 0 <= j["score"] <= 1 and j["band"] in {"Low", "Medium", "High"} and j["reasons"]
    assert client.post("/api/predict", json={**body, "quantity": -1}).status_code == 422


def test_filters_change_results(client):
    all_ = client.get("/api/dashboard").json()["kpis"]["shipments"]
    sub = client.get("/api/dashboard", params={"country": "Nigeria"}).json()["kpis"]["shipments"]
    assert 0 < sub < all_
