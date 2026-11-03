"""Serving-time wrapper around the trained model: scoring, explanations, what-ifs."""
from __future__ import annotations

from typing import Any

import joblib
import numpy as np
import pandas as pd

from .config import ARTIFACTS
from .features import FEATURE_LABELS, FEATURES, HistoryLookup, build_features

# Groups of model features that a human thinks of as ONE decision.
EXPLAIN_GROUPS = {
    "Vendor": ["vendor", "hist_rate_vendor", "hist_n_vendor", "hist_rate_lane", "hist_n_lane"],
    "Destination country": ["country", "hist_rate_country", "hist_rate_lane", "hist_n_lane"],
    "Manufacturing site": ["site", "hist_rate_site"],
    "Channel (fulfil via + mode)": ["fulfill_via", "shipment_mode", "hist_rate_channel"],
    "Incoterm": ["inco_term"],
    "Product group": ["product_group", "sub_classification", "dosage_form", "first_line"],
    "Order size and value": ["quantity", "value", "log_value", "unit_price", "pack_price",
                             "units_per_pack", "value_per_kg"],
    "Shipment weight": ["weight_kg", "weight_missing", "value_per_kg"],
    "Lead time": ["lead_time_days", "lead_time_missing"],
    "Season": ["sched_month", "sched_dow"],
}

INPUT_FIELDS = ["country", "vendor", "site", "fulfill_via", "shipment_mode", "product_group",
                "inco_term", "quantity", "value", "weight_kg", "scheduled_date", "lead_time_days"]


class DelayPredictor:
    def __init__(self, bundle_path=ARTIFACTS / "model.joblib"):
        b = joblib.load(bundle_path)
        self.pipe = b["pipeline"]
        self.threshold: float = b["threshold"]
        self.lookup: HistoryLookup = b["lookup"]
        self.bands: list[dict[str, Any]] = b["bands"]
        self.defaults: dict[str, Any] = b["defaults"]
        self.baseline: dict[str, Any] = b["baseline_row"]
        self.model_name: str = b["model_name"]

    # ---------------------------------------------------------------- helpers
    def _complete(self, rows: list[dict[str, Any]]) -> pd.DataFrame:
        """Fill the fields a user doesn't type with sensible dataset defaults."""
        out = []
        for r in rows:
            r = {k: v for k, v in r.items() if v not in (None, "") and not (isinstance(v, float) and np.isnan(v))}
            r.setdefault("fulfill_via", "Direct Drop")
            r.setdefault("shipment_mode", "Air")
            r.setdefault("product_group", "ARV")
            r.setdefault("site", "Unknown")
            pg = r["product_group"]
            d = self.defaults["by_product_group"].get(pg, self.defaults["overall"])
            row = {
                "sub_classification": d["sub_classification"], "dosage_form": d["dosage_form"],
                "first_line": d["first_line"], "managed_by": "PMO - US",
                "units_per_pack": d["units_per_pack"], "inco_term": "N/A - From RDC"
                if r.get("fulfill_via") == "From RDC" else r.get("inco_term", "EXW"),
            }
            row.update(r)
            qty = float(row.get("quantity", 1) or 1)
            val = float(row.get("value", 0) or 0)
            row["quantity"], row["value"] = qty, val
            row["unit_price"] = val / qty if qty else 0.0
            row["pack_price"] = row["unit_price"] * float(row["units_per_pack"])
            sched = pd.to_datetime(row.get("scheduled_date", pd.Timestamp.today()))
            row["scheduled_date"] = sched
            lead = row.get("lead_time_days")
            row["po_sent_date"] = sched - pd.Timedelta(days=float(lead)) if lead not in (None, "") else pd.NaT
            row["weight_kg"] = row.get("weight_kg", np.nan)
            row["channel"] = f'{row.get("fulfill_via", "")} | {row.get("shipment_mode", "")}'
            out.append(row)
        return pd.DataFrame(out)

    def _features(self, rows: list[dict[str, Any]]) -> pd.DataFrame:
        df = self.lookup.transform(self._complete(rows))
        return build_features(df)

    def score(self, rows: list[dict[str, Any]]) -> np.ndarray:
        return self.pipe.predict_proba(self._features(rows))[:, 1]

    def band(self, p: float) -> dict[str, Any]:
        name = "High" if p >= self.threshold else "Medium" if p >= 0.6 * self.threshold else "Low"
        info = next((b for b in self.bands if b["band"] == name), {})
        return {"band": name, "observed_late_rate": info.get("late_rate"), "band_n": info.get("n")}

    # ---------------------------------------------------------------- predict
    def predict_one(self, row: dict[str, Any]) -> dict[str, Any]:
        X = self._features([row])
        p = float(self.pipe.predict_proba(X)[:, 1][0])
        return {
            "score": p, "threshold": self.threshold, "flag_late": bool(p >= self.threshold),
            **self.band(p), "model": self.model_name,
            "reasons": self._explain(X, p), "what_if": self._what_if(row, p),
            "track_record": self._track_record(X),
        }

    def _track_record(self, X: pd.DataFrame) -> dict[str, Any]:
        r = X.iloc[0]
        return {"vendor_rate": float(r["hist_rate_vendor"]), "country_rate": float(r["hist_rate_country"]),
                "lane_rate": float(r["hist_rate_lane"]), "site_rate": float(r["hist_rate_site"]),
                "channel_rate": float(r["hist_rate_channel"]),
                "vendor_shipments": int(round(np.expm1(r["hist_n_vendor"]))),
                "lane_shipments": int(round(np.expm1(r["hist_n_lane"])))}

    def _explain(self, X: pd.DataFrame, p: float) -> list[dict[str, Any]]:
        """Occlusion: replace one decision group by its dataset-typical value, see the score move."""
        reasons = []
        for name, cols in EXPLAIN_GROUPS.items():
            Xb = X.copy()
            for c in cols:
                Xb[c] = self.baseline[c]
            pb = float(self.pipe.predict_proba(Xb)[:, 1][0])
            reasons.append({"factor": name, "effect": p - pb})
        reasons.sort(key=lambda d: -abs(d["effect"]))
        return reasons

    def _what_if(self, row: dict[str, Any], p: float) -> list[dict[str, Any]]:
        combos = self.defaults["channel_options"]
        alts = []
        for fv, sm in combos:
            if fv == row.get("fulfill_via") and sm == row.get("shipment_mode"):
                continue
            r = dict(row, fulfill_via=fv, shipment_mode=sm)
            if fv == "From RDC":
                r["vendor"] = "SCMS from RDC"
            alts.append((r, f"{fv} via {sm}"))
        if not alts:
            return []
        ps = self.score([a[0] for a in alts])
        res = [{"change": lab, "score": float(s), "delta": float(s - p)} for (_, lab), s in zip(alts, ps)]
        return sorted(res, key=lambda d: d["score"])[:4]

    def predict_batch(self, df: pd.DataFrame) -> pd.DataFrame:
        rows = df.to_dict("records")
        p = self.score(rows)
        out = df.copy()
        out["risk_score"] = np.round(p, 4)
        out["risk_band"] = [self.band(x)["band"] for x in p]
        out["flag_late"] = (p >= self.threshold).astype(int)
        return out
