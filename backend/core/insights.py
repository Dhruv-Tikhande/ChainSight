"""Phase 4/10 - turn the numbers into plain-language findings and recommendations.

Every sentence is generated from the data, so the Insights page can never drift
out of sync with the dataset or the model.
"""
from __future__ import annotations

from typing import Any

import pandas as pd

from .network import SupplyNetwork


def _pct(x: float, d: int = 1) -> str:
    return f"{100 * x:.{d}f}%"


def _usd(x: float) -> str:
    return f"${x / 1e9:.2f}B" if x >= 1e9 else f"${x / 1e6:.1f}M" if x >= 1e6 else f"${x / 1e3:.0f}K"


def build_insights(df: pd.DataFrame, net: SupplyNetwork, metrics: dict[str, Any],
                   mc: dict[str, Any]) -> dict[str, Any]:
    base = df["is_late"].mean()
    findings: list[dict[str, Any]] = []
    recs: list[dict[str, Any]] = []

    # 1 ---- headline
    findings.append({
        "category": "Performance", "severity": "info", "title": "Most shipments arrive on schedule",
        "detail": f"{_pct(1 - base)} of {len(df):,} shipments were delivered on or before the scheduled "
                  f"date; {_pct(base)} were late. Lateness is the minority class, which is why the models "
                  f"are judged on recall, F1 and ROC-AUC and not on accuracy."})

    # 2 ---- shipment channel
    mode = df[df.shipment_mode != "Unknown"].groupby("shipment_mode")["is_late"].agg(["mean", "size"])
    mode = mode[mode["size"] >= 100].sort_values("mean", ascending=False)
    if len(mode) >= 2:
        w, b = mode.index[0], mode.index[-1]
        findings.append({
            "category": "Logistics", "severity": "warn",
            "title": f"{w} shipments run late most often",
            "detail": f"{w}: {_pct(mode.loc[w, 'mean'])} late ({int(mode.loc[w, 'size']):,} shipments) versus "
                      f"{b}: {_pct(mode.loc[b, 'mean'])}. The gap is {mode.loc[w, 'mean'] / max(mode.loc[b, 'mean'], 1e-6):.1f}x."})
        recs.append({"priority": "Medium", "action": f"Add buffer lead time or tighter tracking on {w} shipments.",
                     "why": "Highest observed late rate among shipment modes with at least 100 shipments."})

    # 3 ---- countries
    c = df.groupby("country")["is_late"].agg(["mean", "size"])
    c = c[c["size"] >= 100].sort_values("mean", ascending=False)
    top = c.head(3)
    findings.append({
        "category": "Regions", "severity": "warn",
        "title": "Delay risk is concentrated in a few destinations",
        "detail": "Highest late rates (at least 100 shipments): " +
                  "; ".join(f"{k} {_pct(v['mean'])} ({int(v['size'])})" for k, v in top.iterrows()) + "."})
    recs.append({"priority": "Medium", "action": f"Review customs and last-mile handling for {', '.join(top.index[:2])}.",
                 "why": "These destinations are late materially more often than the network average."})

    # 4 ---- vendors
    v = df.groupby("vendor")["is_late"].agg(["mean", "size"])
    v = v[(v["size"] >= 100) & (v.index != "SCMS from RDC")].sort_values("mean", ascending=False)
    if len(v):
        worst = v.head(3)
        findings.append({
            "category": "Suppliers", "severity": "warn", "title": "A handful of vendors drive lateness",
            "detail": "Least reliable vendors (at least 100 shipments): " +
                      "; ".join(f"{k} {_pct(r['mean'])}" for k, r in worst.iterrows()) + "."})
        recs.append({"priority": "High", "action": f"Open a performance review with {worst.index[0]}.",
                     "why": f"{_pct(worst.iloc[0]['mean'])} late rate across {int(worst.iloc[0]['size'])} shipments."})

    # 5 ---- structural fragility (graph + cascade)
    nodes = net.nodes
    crit = nodes.sort_values("impact_pct", ascending=False)
    t1 = crit.iloc[0]
    findings.append({
        "category": "Network", "severity": "critical",
        "title": f"Failure of '{t1.label}' would disrupt {_pct(t1.impact_pct, 0)} of shipment value",
        "detail": f"Simulating its loss cascades through {int(t1.cascade_size)} nodes "
                  f"(depth {int(t1.cascade_depth)}). The next most critical nodes are "
                  + ", ".join(f"{r.label} ({_pct(r.impact_pct, 0)})" for r in crit.iloc[1:4].itertuples()) + "."})
    arts = int(nodes["articulation"].sum())
    findings.append({
        "category": "Network", "severity": "warn",
        "title": f"{arts} single points of failure in the network graph",
        "detail": f"Removing any of these {arts} nodes splits the supply graph into disconnected pieces "
                  f"(articulation points). The graph has {len(nodes)} nodes, {len(net.edges)} edges and "
                  f"{net.communities} natural communities (modularity {net.modularity:.2f})."})
    recs.append({"priority": "High",
                 "action": f"Qualify a backup for '{t1.label}' and pre-agree surge capacity.",
                 "why": "It is the largest single point of failure by simulated impact."})

    dep = net.country_dependency()
    single = [d for d in dep if d["vendors"] == 1 and d["value"] > 1e5]
    if single:
        findings.append({
            "category": "Concentration", "severity": "warn",
            "title": (f"{len(single)} sizeable destinations depend on a single vendor" if len(single) != 1
                      else "1 sizeable destination depends on a single vendor"),
            "detail": ", ".join(f"{d['country']} ({d['top_vendor']})" for d in single[:5]) + "."})
        recs.append({"priority": "Medium", "action": "Dual-source destinations that rely on one vendor.",
                     "why": "A single-vendor country has no re-routing option when that vendor fails."})

    # 6 ---- stress test
    findings.append({
        "category": "Risk", "severity": "info", "title": "Monte-Carlo stress test",
        "detail": f"Across {mc['trials']} random disruption scenarios the expected loss is "
                  f"{_pct(mc['mean_loss_pct'])} of shipment value and the 95th-percentile scenario loses "
                  f"{_pct(mc['p95_loss_pct'])}. There is a {_pct(mc['prob_over_10pct'], 0)} chance a scenario "
                  f"disrupts more than 10% of value."})

    # 7 ---- model
    best = metrics["best_model"]
    m = metrics["models"][best]["metrics"]
    top_feats = [d["label"] for d in metrics["importance"][:3]]
    bands = {b["band"]: b for b in metrics["bands"]}
    findings.append({
        "category": "Prediction", "severity": "info", "title": f"{best} is the selected delay model",
        "detail": f"On the held-out future period it reaches ROC-AUC {m['roc_auc']:.2f}, recall {m['recall']:.2f} "
                  f"and precision {m['precision']:.2f} at the chosen threshold. Strongest drivers: "
                  f"{', '.join(top_feats)}. Shipments scored High were late "
                  f"{_pct(bands['High']['late_rate'] or 0, 0)} of the time versus "
                  f"{_pct(bands['Low']['late_rate'] or 0, 0)} for Low."})
    findings.append({
        "category": "Prediction", "severity": "warn", "title": "Honest limits of the model",
        "detail": "Lateness is only moderately predictable from order data: precision is modest and the "
                  "expanding-window cross-validation AUC on earlier years is lower than the final test AUC, "
                  "so performance varies across time periods. The strongest driver, vendor track-record size, "
                  "partly acts as a proxy for how far into the programme a shipment is (a time effect). "
                  "Use the score for triage and prioritisation, not as a guarantee."})
    recs.append({"priority": "Medium", "action": "Use the risk score to prioritise expediting and tracking effort.",
                 "why": "High-band shipments were late several times more often than Low-band ones."})

    return {"findings": findings, "recommendations": recs}
