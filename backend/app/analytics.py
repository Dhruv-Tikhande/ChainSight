"""Pandas analytics behind the dashboard and risk-analytics pages (all filterable)."""
from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd

DIMENSIONS = {
    "vendor": "vendor", "country": "country", "mode": "shipment_mode", "product_group": "product_group",
    "incoterm": "inco_term", "site": "site", "channel": "channel", "year": "year",
    "fulfil_via": "fulfill_via",
}


def apply_filters(df: pd.DataFrame, country: str | None, product_group: str | None,
                  mode: str | None, year_from: int | None, year_to: int | None) -> pd.DataFrame:
    m = pd.Series(True, index=df.index)
    if country:
        m &= df["country"].isin(country.split("|"))
    if product_group:
        m &= df["product_group"].isin(product_group.split("|"))
    if mode:
        m &= df["shipment_mode"].isin(mode.split("|"))
    if year_from:
        m &= df["year"] >= year_from
    if year_to:
        m &= df["year"] <= year_to
    return df[m]


def dashboard(df: pd.DataFrame, threshold: float) -> dict[str, Any]:
    if df.empty:
        return {"empty": True}
    late = df[df.is_late == 1]
    q = df.assign(q=df["scheduled_date"].dt.to_period("Q").dt.start_time)
    trend = q.groupby("q").agg(shipments=("is_late", "size"), late_rate=("is_late", "mean"),
                               value=("value", "sum")).reset_index()
    trend = trend[trend["shipments"] >= 20]  # near-empty quarters give misleading 0% / 100% rates
    trend["q"] = trend["q"].dt.strftime("%Y-%m-%d")
    cty = df.groupby(["country", "iso3"]).agg(shipments=("is_late", "size"), value=("value", "sum"),
                                              late_rate=("is_late", "mean")).reset_index()
    chan = df.groupby("channel").agg(shipments=("is_late", "size"), late_rate=("is_late", "mean"),
                                     value=("value", "sum")).reset_index().sort_values("shipments", ascending=False)
    ven = df.groupby("vendor").agg(shipments=("is_late", "size"), late_rate=("is_late", "mean"),
                                   value=("value", "sum")).reset_index()
    ven = ven[(ven.shipments >= 50)].sort_values("late_rate", ascending=False).head(8)
    prod = df.groupby("product_group").agg(shipments=("is_late", "size"), late_rate=("is_late", "mean"),
                                           value=("value", "sum")).reset_index()
    recent = df[df["scheduled_date"] >= df["scheduled_date"].max() - pd.Timedelta(days=365)]
    return {
        "kpis": {
            "shipments": int(len(df)), "value": float(df["value"].sum()),
            "late_rate": float(df["is_late"].mean()), "on_time_rate": float(1 - df["is_late"].mean()),
            "avg_days_late": float(late["delay_days"].mean()) if len(late) else 0.0,
            "p90_days_late": float(late["delay_days"].quantile(0.9)) if len(late) else 0.0,
            "countries": int(df["country"].nunique()), "vendors": int(df["vendor"].nunique()),
            "high_risk_share_recent": float((recent["pred_prob"] >= threshold).mean()) if len(recent) else 0.0,
            "late_value": float(late["value"].sum()),
        },
        "trend": trend.to_dict("records"),
        "countries": cty.to_dict("records"),
        "channels": chan.to_dict("records"),
        "vendors": ven.to_dict("records"),
        "products": prod.to_dict("records"),
    }


def delay_by(df: pd.DataFrame, dim: str, min_n: int = 30, top: int = 25) -> list[dict[str, Any]]:
    col = DIMENSIONS[dim]
    g = df.groupby(col).agg(shipments=("is_late", "size"), late_rate=("is_late", "mean"),
                            avg_delay=("delay_days", "mean"), value=("value", "sum")).reset_index()
    g = g[g.shipments >= min_n].sort_values("late_rate", ascending=False).head(top)
    g = g.rename(columns={col: "name"})
    g["name"] = g["name"].astype(str)
    return g.to_dict("records")


def heatmap(df: pd.DataFrame, rows: str = "vendor", cols: str = "country", nr: int = 12, nc: int = 14) -> dict:
    r, c = DIMENSIONS[rows], DIMENSIONS[cols]
    top_r = df[r].value_counts().head(nr).index.tolist()
    top_c = df[c].value_counts().head(nc).index.tolist()
    sub = df[df[r].isin(top_r) & df[c].isin(top_c)]
    rate = sub.pivot_table(index=r, columns=c, values="is_late", aggfunc="mean").reindex(index=top_r, columns=top_c)
    cnt = sub.pivot_table(index=r, columns=c, values="is_late", aggfunc="size").reindex(index=top_r, columns=top_c)
    rate = rate.where(cnt >= 5)
    return {"rows": top_r, "cols": top_c,
            "z": [[None if pd.isna(v) else float(v) for v in row] for row in rate.to_numpy()],
            "n": [[0 if pd.isna(v) else int(v) for v in row] for row in cnt.to_numpy()]}


def distribution(df: pd.DataFrame) -> dict[str, Any]:
    d = df["delay_days"].clip(-60, 60)
    h, e = np.histogram(d, bins=np.arange(-60.5, 61.5, 1))  # one bin per whole day
    centres = (e[:-1] + e[1:]) / 2
    lv = np.log10(df["value"].clip(lower=1))
    hv, ev = np.histogram(lv, bins=24)
    late_val = df.assign(lb=pd.cut(df["delay_days"], [0, 7, 14, 30, 60, 1000],
                                   labels=["1-7", "8-14", "15-30", "31-60", "60+"]))
    sev = late_val[late_val.is_late == 1].groupby("lb", observed=False).size()
    return {
        "delay_hist": {"x": [float(x) for x in centres], "y": [int(v) for v in h]},
        "value_hist": {"x": [float(x) for x in ev[:-1]], "y": [int(v) for v in hv]},
        "severity": [{"bucket": str(k), "shipments": int(v)} for k, v in sev.items()],
        "stats": {"early": float((df.delay_days < 0).mean()), "on_time": float((df.delay_days == 0).mean()),
                  "late": float((df.delay_days > 0).mean()), "median_value": float(df["value"].median())},
    }


def correlation(df: pd.DataFrame) -> dict[str, Any]:
    cols = {"quantity": "Quantity", "value": "Order value", "unit_price": "Unit price",
            "weight_kg": "Weight", "freight_usd": "Freight cost", "units_per_pack": "Units/pack",
            "hist_rate_vendor": "Vendor past late rate", "hist_rate_country": "Country past late rate",
            "delay_days": "Delay days", "is_late": "Is late"}
    sub = df[list(cols)].copy()
    corr = sub.corr(method="spearman")
    return {"labels": list(cols.values()), "z": [[None if pd.isna(v) else round(float(v), 3) for v in r]
                                                  for r in corr.to_numpy()]}


def seasonality(df: pd.DataFrame) -> dict[str, Any]:
    pv = df.pivot_table(index="year", columns=df["scheduled_date"].dt.month, values="is_late", aggfunc="mean")
    cnt = df.pivot_table(index="year", columns=df["scheduled_date"].dt.month, values="is_late", aggfunc="size")
    pv = pv.where(cnt >= 10)
    by_m = df.groupby(df["scheduled_date"].dt.month)["is_late"].mean()
    return {"years": [int(y) for y in pv.index], "months": list(range(1, 13)),
            "z": [[None if pd.isna(v) else float(v) for v in pv.reindex(columns=range(1, 13)).loc[y]] for y in pv.index],
            "by_month": [float(by_m.get(m, np.nan)) if m in by_m.index else None for m in range(1, 13)]}
