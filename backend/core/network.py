"""Phase 6 - supply-chain network construction and graph analytics."""
from __future__ import annotations

from typing import Any

import networkx as nx
import numpy as np
import pandas as pd

from .cascade import CascadeEngine
from .config import COUNTRY_ISO3, DEFAULT_CASCADE_THRESHOLD, RANDOM_STATE, TIERS, get_logger

log = get_logger(__name__)

PRIOR_RATE, PRIOR_K = 0.115, 20


def _shrink(late: float, n: float) -> float:
    return (late + PRIOR_K * PRIOR_RATE) / (n + PRIOR_K)


class SupplyNetwork:
    """Builds the 4-tier directed graph and exposes analytics + the cascade engine."""

    def __init__(self, df: pd.DataFrame):
        self.df = df.copy()
        if "pred_prob" not in self.df:
            self.df["pred_prob"] = self.df["is_late"].mean()
        self.df["flow"] = self.df["value"].clip(lower=1.0)
        self._build_tables()
        self._build_graph()
        self.engine = CascadeEngine(self.shipments, self.nodes, self.edges)
        self._analyse()

    # ----------------------------------------------------------------- tables
    def _build_tables(self) -> None:
        d = self.df
        specs = [("site", "S"), ("vendor", "V"), ("channel", "R"), ("country", "C")]
        rows = []
        for tier, (col, pre) in enumerate(specs):
            g = d.groupby(col).agg(shipments=("flow", "size"), value=("flow", "sum"),
                                   late=("is_late", "sum"), pred=("pred_prob", "mean"))
            for name, r in g.iterrows():
                obs = _shrink(r["late"], r["shipments"])
                rows.append({
                    "id": f"{pre}:{name}", "label": name, "tier": tier, "tier_name": TIERS[tier].key,
                    "shipments": int(r["shipments"]), "value": float(r["value"]),
                    "late_rate": float(r["late"] / r["shipments"]), "late_rate_shrunk": float(obs),
                    "model_risk": float(r["pred"]), "risk": float(0.5 * obs + 0.5 * r["pred"]),
                    "iso3": COUNTRY_ISO3.get(name) if tier == 3 else None,
                })
        self.nodes = pd.DataFrame(rows).sort_values(["tier", "value"], ascending=[True, False]).reset_index(drop=True)
        idx = {k: i for i, k in enumerate(self.nodes["id"])}
        self._idx = idx

        d = d.assign(s_id="S:" + d["site"], v_id="V:" + d["vendor"],
                     r_id="R:" + d["channel"], c_id="C:" + d["country"])
        for k in ["s", "v", "r", "c"]:
            d[f"{k}_idx"] = d[f"{k}_id"].map(idx)
        d["vendor_name"], d["country_name"] = d["vendor"], d["country"]
        self.shipments = d

        er = []
        for a, b in [("s", "v"), ("v", "r"), ("r", "c")]:
            g = d.groupby([f"{a}_idx", f"{b}_idx"]).agg(
                flow=("flow", "sum"), shipments=("flow", "size"), late=("is_late", "mean")).reset_index()
            g.columns = ["source_idx", "target_idx", "flow", "shipments", "late_rate"]
            er.append(g)
        self.edges = pd.concat(er, ignore_index=True)
        self.edges["source"] = self.nodes["id"].to_numpy()[self.edges["source_idx"]]
        self.edges["target"] = self.nodes["id"].to_numpy()[self.edges["target_idx"]]

    def _build_graph(self) -> None:
        G = nx.DiGraph()
        for r in self.nodes.itertuples():
            G.add_node(r.id, label=r.label, tier=r.tier, value=r.value)
        for r in self.edges.itertuples():
            G.add_edge(r.source, r.target, weight=float(r.flow), shipments=int(r.shipments))
        self.G = G

    # -------------------------------------------------------------- analytics
    def _analyse(self) -> None:
        G, nodes = self.G, self.nodes
        U = G.to_undirected()
        for u, v, dta in U.edges(data=True):
            dta["lw"] = float(np.log1p(dta["weight"]))

        btw = nx.betweenness_centrality(U)
        pr = nx.pagerank(U, weight="lw")
        comms = nx.community.louvain_communities(U, weight="lw", seed=RANDOM_STATE)
        comm_of = {n: i for i, c in enumerate(sorted(comms, key=len, reverse=True)) for n in c}
        arts = set(nx.articulation_points(U))

        nodes["degree"] = nodes["id"].map(dict(U.degree()))
        nodes["in_degree"] = nodes["id"].map(dict(G.in_degree()))
        nodes["out_degree"] = nodes["id"].map(dict(G.out_degree()))
        nodes["betweenness"] = nodes["id"].map(btw)
        nodes["pagerank"] = nodes["id"].map(pr)
        nodes["community"] = nodes["id"].map(comm_of)
        nodes["articulation"] = nodes["id"].isin(arts)

        imp = self.engine.single_failure_impacts(DEFAULT_CASCADE_THRESHOLD)
        nodes["impact_pct"] = imp["impact_pct"].to_numpy()
        nodes["impact_value"] = imp["impact_value"].to_numpy()
        nodes["cascade_size"] = imp["nodes_failed"].to_numpy()
        nodes["cascade_depth"] = imp["depth"].to_numpy()

        def pct(s: pd.Series) -> pd.Series:
            return s.rank(pct=True)
        nodes["criticality"] = (0.5 * pct(nodes["impact_pct"]) + 0.25 * pct(nodes["betweenness"])
                                + 0.25 * pct(nodes["pagerank"])) * 100
        # mirror analytics into the engine's node frame
        self.engine.nodes = nodes
        self._layout()
        self.communities = len(comms)
        self.modularity = float(nx.community.modularity(U, comms, weight="lw"))
        log.info("Graph: %s nodes, %s edges, %s communities (Q=%.2f), %s articulation points",
                 G.number_of_nodes(), G.number_of_edges(), self.communities, self.modularity, len(arts))

    def _layout(self) -> None:
        """Tiered layout; vertical order refined by barycentre sweeps to cut edge crossings."""
        nodes, edges = self.nodes, self.edges
        pos_y = {}
        order = {t: list(nodes[nodes.tier == t].sort_values("value", ascending=False)["id"]) for t in range(4)}
        neigh = {i: [] for i in nodes["id"]}
        for r in edges.itertuples():
            neigh[r.source].append(r.target)
            neigh[r.target].append(r.source)

        off: dict[str, float] = {}
        rows_in: dict[int, int] = {}

        def assign(t: int) -> None:
            # the two crowded tiers (88 sites, 73 vendors) are split into two staggered sub-columns
            m = len(order[t])
            sub = 2 if t in (0, 1) else 1
            rows = -(-m // sub)
            rows_in[t] = rows
            for k, nid in enumerate(order[t]):
                pos_y[nid] = (k // sub + 0.5) / rows
                off[nid] = ((k % sub) - 0.5) * 2 * 26 if sub == 2 else 0.0

        for t in range(4):
            assign(t)
        for sweep in range(6):
            tiers = range(1, 4) if sweep % 2 == 0 else range(2, -1, -1)
            for t in tiers:
                ref = t - 1 if sweep % 2 == 0 else t + 1
                refset = set(order[ref])

                def bary(nid: str) -> float:
                    ys = [pos_y[x] for x in neigh[nid] if x in refset]
                    return float(np.mean(ys)) if ys else pos_y[nid]
                order[t].sort(key=bary)
                assign(t)
        height = max(rows_in.values()) * 17
        tier_of = self.nodes.set_index("id")["tier"]
        self.positions = {nid: {"x": float(tier_of[nid] * 400 + off[nid]), "y": float(y * height)}
                          for nid, y in pos_y.items()}

    # ----------------------------------------------------------------- export
    def export(self) -> dict[str, Any]:
        n = self.nodes.copy()
        n["x"] = n["id"].map(lambda i: self.positions[i]["x"])
        n["y"] = n["id"].map(lambda i: self.positions[i]["y"])
        node_recs = json_safe(n.drop(columns=["iso3"] if False else []).to_dict("records"))
        e = self.edges[["source", "target", "flow", "shipments", "late_rate"]]
        return {
            "nodes": node_recs,
            "edges": json_safe(e.to_dict("records")),
            "stats": {
                "nodes": int(len(n)), "edges": int(len(e)), "communities": self.communities,
                "modularity": self.modularity, "articulation_points": int(n["articulation"].sum()),
                "density": float(nx.density(self.G)),
                "tier_counts": {t.key: int((n.tier == t.index).sum()) for t in TIERS},
            },
        }

    def country_dependency(self) -> list[dict[str, Any]]:
        """Concentration of each country's inbound value across vendors (HHI)."""
        d = self.shipments
        rows = []
        for country, g in d.groupby("country"):
            by_v = g.groupby("vendor")["flow"].sum()
            share = by_v / by_v.sum()
            top = share.sort_values(ascending=False)
            rows.append({"country": country, "iso3": COUNTRY_ISO3.get(country),
                         "vendors": int(len(by_v)), "top_vendor": top.index[0],
                         "top_share": float(top.iloc[0]), "hhi": float((share ** 2).sum()),
                         "value": float(by_v.sum())})
        return sorted(rows, key=lambda r: -r["hhi"])


def json_safe(obj: Any) -> Any:
    """Convert numpy / pandas scalars so FastAPI & json can serialise them."""
    if isinstance(obj, dict):
        return {k: json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [json_safe(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        return None if np.isnan(obj) else float(obj)
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, float) and np.isnan(obj):
        return None
    return obj
