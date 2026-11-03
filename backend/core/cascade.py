"""Phase 7 - cascading-failure engine (the project's core novelty).

Model: supply flows through four tiers  Site -> Vendor -> Channel -> Country.
Failure propagates DOWNSTREAM by supply starvation:

    a node fails when it loses >= theta of its inbound value
    (all its inbound flow that came from already-failed nodes)

and the rounds repeat until nothing new fails.  Value is the flow weight (USD).
Everything is vectorised with numpy so a simulation takes milliseconds and the
Monte-Carlo stress test can run hundreds of scenarios.
"""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix
from scipy.sparse.csgraph import connected_components

from .config import BASE_FAILURE_SCALE, DEFAULT_CASCADE_THRESHOLD, DEFAULT_SURGE_CAPACITY

TIER_NAMES = ["site", "vendor", "channel", "country"]


class CascadeEngine:
    def __init__(self, shipments: pd.DataFrame, nodes: pd.DataFrame, edges: pd.DataFrame):
        """
        shipments: needs s_idx, v_idx, r_idx, c_idx, flow, product_group, vendor_name, country_name
        nodes:     indexed 0..N-1 with columns id, label, tier, risk
        edges:     source_idx, target_idx, flow
        """
        self.ship = shipments.reset_index(drop=True)
        self.nodes = nodes.reset_index(drop=True)
        self.n = len(self.nodes)
        self.tier = self.nodes["tier"].to_numpy()
        self.ids = self.nodes["id"].tolist()
        self.id_to_idx = {k: i for i, k in enumerate(self.ids)}

        F = np.zeros((self.n, self.n))
        for s, t, w in zip(edges["source_idx"], edges["target_idx"], edges["flow"]):
            F[s, t] += w
        self.F = F
        self.in_total = F.sum(axis=0)
        self.path_idx = self.ship[["s_idx", "v_idx", "r_idx", "c_idx"]].to_numpy()
        self.flow = self.ship["flow"].to_numpy(float)
        self.total_value = float(self.flow.sum())
        A = (F + F.T) > 0
        self._adj = csr_matrix(A)
        self._comp_before = self._components(np.ones(self.n, bool))

    # ------------------------------------------------------------------ core
    def cascade(self, origins: list[int], theta: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
        """Return (failed mask, round of failure (-1 = not failed), lost share per node)."""
        failed = np.zeros(self.n, bool)
        rnd = np.full(self.n, -1)
        failed[origins] = True
        rnd[origins] = 0
        r = 0
        while True:
            lost = failed.astype(float) @ self.F
            share = np.divide(lost, self.in_total, out=np.zeros(self.n), where=self.in_total > 0)
            new = (share >= theta) & ~failed & (self.tier > 0)
            if not new.any():
                break
            r += 1
            failed |= new
            rnd[new] = r
        lost = failed.astype(float) @ self.F
        share = np.divide(lost, self.in_total, out=np.zeros(self.n), where=self.in_total > 0)
        return failed, rnd, share

    def _lost_mask(self, failed: np.ndarray) -> np.ndarray:
        """Shipments whose path touches any failed node."""
        return failed[self.path_idx].any(axis=1)

    def _components(self, alive: np.ndarray) -> tuple[int, float]:
        if alive.sum() == 0:
            return 0, 0.0
        sub = self._adj[alive][:, alive]
        k, labels = connected_components(sub, directed=False)
        largest = np.bincount(labels).max() / alive.sum()
        return int(k), float(largest)

    # ------------------------------------------------------------- simulate
    def simulate(self, origin_id: str, theta: float = DEFAULT_CASCADE_THRESHOLD,
                 surge: float = DEFAULT_SURGE_CAPACITY) -> dict[str, Any]:
        o = self.id_to_idx[origin_id]
        failed, rnd, share = self.cascade([o], theta)
        lost = self._lost_mask(failed)
        direct = (self.path_idx == o).any(axis=1)
        value_lost = float(self.flow[lost].sum())
        direct_value = float(self.flow[direct].sum())

        # --- timeline of failures
        rounds = []
        for r in range(int(rnd.max()) + 1):
            members = np.where(rnd == r)[0]
            rounds.append({
                "round": r,
                "nodes": [{"id": self.ids[i], "label": self.nodes.at[i, "label"],
                           "tier": int(self.tier[i]), "lost_share": float(min(share[i], 1.0)),
                           "value": float(self.nodes.at[i, "value"])} for i in
                          sorted(members, key=lambda i: -self.nodes.at[i, "value"])],
            })

        # --- node & edge status (for colouring the graph)
        status = {}
        for i in range(self.n):
            if failed[i]:
                st = "origin" if i == o else "failed"
            elif share[i] > 0:
                st = "degraded"
            else:
                st = "ok"
            status[self.ids[i]] = {"status": st, "round": int(rnd[i]),
                                   "lost_share": float(min(share[i], 1.0))}
        degraded = [{"id": self.ids[i], "label": self.nodes.at[i, "label"], "tier": int(self.tier[i]),
                     "lost_share": float(share[i])} for i in np.argsort(-share)
                    if not failed[i] and share[i] > 0][:25]

        # --- country-level impact
        c_idx = self.path_idx[:, 3]
        by_country = []
        for c in np.where(self.tier == 3)[0]:
            m = c_idx == c
            tot = self.flow[m].sum()
            lo = self.flow[m & lost].sum()
            if lo > 0:
                by_country.append({
                    "country": self.nodes.at[c, "label"], "iso3": self.nodes.at[c, "iso3"],
                    "lost_value": float(lo), "lost_pct": float(lo / tot) if tot else 0.0,
                    "status": "cut_off" if lo >= tot - 1e-9 else "degraded"})
        by_country.sort(key=lambda d: -d["lost_value"])

        pg = self.ship.loc[lost].groupby("product_group")["flow"].sum().sort_values(ascending=False)
        by_pg = [{"product_group": k, "lost_value": float(v)} for k, v in pg.items()]

        # --- fragmentation
        alive = ~failed
        comp_after, largest_after = self._components(alive)
        comp_before, largest_before = self._comp_before

        summary = {
            "total_value": self.total_value,
            "value_lost": value_lost,
            "disruption_pct": value_lost / self.total_value if self.total_value else 0.0,
            "direct_value": direct_value,
            "cascade_value": value_lost - direct_value,
            "shipments_lost": int(lost.sum()),
            "shipments_total": int(len(lost)),
            "nodes_failed": int(failed.sum()),
            "nodes_degraded": int(((share > 0) & ~failed).sum()),
            "depth": int(rnd.max()),
            "failed_by_tier": {TIER_NAMES[t]: int((failed & (self.tier == t)).sum()) for t in range(4)},
            "countries_affected": len(by_country),
            "countries_cut_off": sum(1 for c in by_country if c["status"] == "cut_off"),
            "countries_total": int((self.tier == 3).sum()),
        }
        fragmentation = {
            "components_before": comp_before, "components_after": comp_after,
            "largest_share_before": largest_before, "largest_share_after": largest_after,
            "surviving_nodes": int(alive.sum()),
        }
        recovery = self._recovery(lost, failed, surge, o)
        return {
            "origin": {"id": origin_id, "label": self.nodes.at[o, "label"], "tier": int(self.tier[o])},
            "params": {"theta": theta, "surge": surge},
            "summary": summary, "fragmentation": fragmentation, "rounds": rounds,
            "degraded": degraded, "by_country": by_country[:30], "by_product_group": by_pg,
            "recovery": recovery, "node_status": status,
        }

    # -------------------------------------------------------------- recovery
    def _recovery(self, lost: np.ndarray, failed: np.ndarray, surge: float, origin: int) -> dict[str, Any]:
        s = self.ship
        lost_df = s[lost]
        # Alternatives: shipments whose supply path (site, vendor, channel) survives.  The
        # destination node is ignored on purpose - a starved country is exactly what we
        # want to re-supply.  If the origin IS a country, there is nothing to re-route.
        alt_ok = ~failed[self.path_idx[:, :3]].any(axis=1)
        if self.tier[origin] == 3:
            alt_ok &= False
        ok_df = s[alt_ok]
        if lost_df.empty:
            return {"recoverable_value": 0.0, "recoverable_pct": 0.0, "residual_value": 0.0, "paths": []}
        lane_lost = lost_df.groupby(["country_name", "product_group"])["flow"].sum()
        lane_ok = ok_df.groupby(["country_name", "product_group", "vendor_name"]).agg(
            value=("flow", "sum"), late=("is_late", "mean"), n=("flow", "size")).reset_index()
        pg_ok = ok_df.groupby(["product_group", "vendor_name"])["flow"].sum().reset_index()

        paths, recoverable_total = [], 0.0
        for (country, pgrp), lost_v in lane_lost.sort_values(ascending=False).items():
            alts = lane_ok[(lane_ok.country_name == country) & (lane_ok.product_group == pgrp)]
            alts = alts[alts.vendor_name != "SCMS from RDC"] if len(alts[alts.vendor_name != "SCMS from RDC"]) else alts
            capacity = float(alts["value"].sum() * surge)
            rec = min(float(lost_v), capacity)
            recoverable_total += rec
            cands = []
            if rec == 0:
                c = pg_ok[pg_ok.product_group == pgrp].sort_values("flow", ascending=False).head(3)
                cands = [{"vendor": r.vendor_name, "note": "qualified for this product elsewhere"}
                         for r in c.itertuples()]
            paths.append({
                "country": country, "product_group": pgrp, "lost_value": float(lost_v),
                "recoverable_value": rec, "recoverable_pct": rec / float(lost_v),
                "alternatives": [{"vendor": r.vendor_name, "lane_value": float(r.value),
                                  "late_rate": float(r.late), "shipments": int(r.n)}
                                 for r in alts.sort_values("value", ascending=False).head(3).itertuples()],
                "candidates_to_qualify": cands,
            })
        total_lost = float(lane_lost.sum())
        return {
            "recoverable_value": recoverable_total,
            "recoverable_pct": recoverable_total / total_lost if total_lost else 0.0,
            "residual_value": total_lost - recoverable_total,
            "paths": paths[:12],
            "assumption": f"Surviving vendors on the same country + product-group lane can absorb "
                          f"{surge:.0%} of their historical volume.",
        }

    # ------------------------------------------------------ criticality scan
    def single_failure_impacts(self, theta: float = DEFAULT_CASCADE_THRESHOLD) -> pd.DataFrame:
        rows = []
        for i in range(self.n):
            failed, rnd, _ = self.cascade([i], theta)
            lost = self._lost_mask(failed)
            rows.append({"idx": i, "id": self.ids[i], "impact_value": float(self.flow[lost].sum()),
                         "nodes_failed": int(failed.sum()), "depth": int(rnd.max())})
        out = pd.DataFrame(rows)
        out["impact_pct"] = out["impact_value"] / self.total_value
        return out

    # ----------------------------------------------------------- Monte Carlo
    def monte_carlo(self, trials: int = 500, stress: float = 1.0,
                    theta: float = DEFAULT_CASCADE_THRESHOLD, seed: int = 42) -> dict[str, Any]:
        rng = np.random.default_rng(seed)
        risk = self.nodes["risk"].to_numpy()
        p = np.clip(BASE_FAILURE_SCALE * risk * stress, 0.002, 0.6)
        p[self.tier == 3] = 0.0  # destination countries are demand points, not failure sources
        failed = rng.random((trials, self.n)) < p
        init_failed = failed.sum(axis=1)
        while True:
            lost = failed.astype(float) @ self.F
            share = np.divide(lost, self.in_total, out=np.zeros_like(lost), where=self.in_total > 0)
            new = (share >= theta) & ~failed & (self.tier > 0)
            if not new.any():
                break
            failed |= new
        lost_ship = failed[:, self.path_idx].any(axis=2)  # trials x shipments
        loss = lost_ship @ self.flow
        pct = loss / self.total_value
        hist, edges = np.histogram(pct * 100, bins=24, range=(0, max(5.0, float(np.ceil(pct.max() * 100)))))
        impacts = self.single_failure_impacts(theta)
        impacts["p_fail"] = p
        impacts["expected_loss"] = impacts["impact_value"] * impacts["p_fail"]
        top = impacts.sort_values("expected_loss", ascending=False).head(10)
        return {
            "trials": trials, "stress": stress, "theta": theta,
            "mean_loss_pct": float(pct.mean()), "median_loss_pct": float(np.median(pct)),
            "p90_loss_pct": float(np.quantile(pct, 0.9)), "p95_loss_pct": float(np.quantile(pct, 0.95)),
            "max_loss_pct": float(pct.max()),
            "expected_loss_value": float(loss.mean()), "var95_value": float(np.quantile(loss, 0.95)),
            "prob_over_10pct": float((pct > 0.10).mean()), "prob_over_25pct": float((pct > 0.25).mean()),
            "mean_initial_failures": float(init_failed.mean()),
            "histogram": {"bins": [float(x) for x in edges], "counts": [int(c) for c in hist]},
            "top_contributors": [{"id": r.id, "label": self.nodes.at[r.idx, "label"],
                                  "tier": int(self.tier[r.idx]), "p_fail": float(r.p_fail),
                                  "impact_pct": float(r.impact_pct),
                                  "expected_loss": float(r.expected_loss)} for r in top.itertuples()],
        }
