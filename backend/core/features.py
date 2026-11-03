"""Phase 3 - feature engineering.

LEAKAGE RULE: only information known when the order is placed may be a feature.
Delivered date, delay days and freight invoice (billed after shipping) are excluded.
"""
from __future__ import annotations

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

CATEGORICAL = [
    "country", "fulfill_via", "inco_term", "shipment_mode", "product_group",
    "sub_classification", "vendor", "site", "dosage_form", "first_line", "managed_by",
]
HIST_KEYS = {
    "vendor": ["vendor"], "site": ["site"], "country": ["country"],
    "channel": ["channel"], "lane": ["vendor", "country"],
}
HIST_PRIOR = 0.10   # prior late rate used for shrinkage
HIST_K = 20         # pseudo-count: how strongly we shrink towards the prior
HIST_COLS = [f"hist_rate_{k}" for k in HIST_KEYS] + ["hist_n_vendor", "hist_n_lane"]

NUMERIC = [
    "quantity", "value", "unit_price", "pack_price", "units_per_pack", "weight_kg",
    "lead_time_days", "sched_month", "sched_dow", "log_value", "value_per_kg",
] + HIST_COLS
FLAGS = ["weight_missing", "lead_time_missing"]
FEATURES = CATEGORICAL + NUMERIC + FLAGS

# Human-friendly names for the UI
FEATURE_LABELS = {
    "country": "Destination country", "fulfill_via": "Fulfil via", "inco_term": "Incoterm",
    "shipment_mode": "Shipment mode", "product_group": "Product group",
    "sub_classification": "Sub-classification", "vendor": "Vendor",
    "site": "Manufacturing site", "dosage_form": "Dosage form", "first_line": "First-line drug",
    "managed_by": "Managed by", "quantity": "Quantity", "value": "Order value",
    "unit_price": "Unit price", "pack_price": "Pack price", "units_per_pack": "Units per pack",
    "weight_kg": "Weight (kg)", "lead_time_days": "Lead time (days)",
    "sched_month": "Scheduled month", "sched_dow": "Scheduled weekday",
    "log_value": "Order value (log)", "value_per_kg": "Value per kg",
    "weight_missing": "Weight not recorded", "lead_time_missing": "PO date not captured",
    "hist_rate_vendor": "Vendor past late rate", "hist_rate_site": "Site past late rate",
    "hist_rate_country": "Country past late rate", "hist_rate_channel": "Channel past late rate",
    "hist_rate_lane": "Vendor-country lane past late rate",
    "hist_n_vendor": "Vendor track-record size", "hist_n_lane": "Lane track-record size",
}


def _shrunk(late: np.ndarray, n: np.ndarray) -> np.ndarray:
    return (late + HIST_K * HIST_PRIOR) / (n + HIST_K)


def _key(df: pd.DataFrame, cols: list[str]) -> pd.Series:
    return df[cols].astype(str).agg("|".join, axis=1) if len(cols) > 1 else df[cols[0]].astype(str)


def add_history_features(df: pd.DataFrame) -> pd.DataFrame:
    """Leakage-safe 'track record' features for TRAINING rows.

    For each shipment we only count earlier shipments of the same vendor/site/country/...
    whose delivery had ALREADY happened before this shipment's scheduled date, and we
    exclude the row itself.  Rates are shrunk towards HIST_PRIOR for small samples.
    """
    out = df.copy()
    sched = out["scheduled_date"].to_numpy("datetime64[ns]")
    deliv = out["delivered_date"].to_numpy("datetime64[ns]")
    late = out["is_late"].to_numpy()
    self_early = (deliv < sched).astype(int)  # row would otherwise count itself
    for name, cols in HIST_KEYS.items():
        key = _key(out, cols).to_numpy()
        n_arr = np.zeros(len(out))
        l_arr = np.zeros(len(out))
        for k in np.unique(key):
            idx = np.where(key == k)[0]
            order = idx[np.argsort(deliv[idx], kind="stable")]
            d_sorted = deliv[order]
            cum = np.concatenate([[0], np.cumsum(late[order])])
            pos = np.searchsorted(d_sorted, sched[idx], side="left")
            n_arr[idx] = pos - self_early[idx]
            l_arr[idx] = cum[pos]  # self-early rows are never late, so no correction
        out[f"hist_rate_{name}"] = _shrunk(l_arr, n_arr)
        if name in ("vendor", "lane"):
            out[f"hist_n_{name}"] = np.log1p(n_arr)
    return out


class HistoryLookup:
    """'As of today' track-record tables used to score NEW shipments at serving time."""

    def __init__(self, df: pd.DataFrame):
        self.tables: dict[str, dict[str, tuple[int, int]]] = {}
        for name, cols in HIST_KEYS.items():
            g = df.assign(_k=_key(df, cols)).groupby("_k")["is_late"].agg(["size", "sum"])
            self.tables[name] = {k: (int(r["size"]), int(r["sum"])) for k, r in g.iterrows()}

    def transform(self, df: pd.DataFrame) -> pd.DataFrame:
        out = df.copy()
        for name, cols in HIST_KEYS.items():
            keys = _key(out, cols)
            n = keys.map(lambda k: self.tables[name].get(k, (0, 0))[0]).to_numpy(float)
            l = keys.map(lambda k: self.tables[name].get(k, (0, 0))[1]).to_numpy(float)
            out[f"hist_rate_{name}"] = _shrunk(l, n)
            if name in ("vendor", "lane"):
                out[f"hist_n_{name}"] = np.log1p(n)
        return out


def build_features(df: pd.DataFrame) -> pd.DataFrame:
    """Return the model input frame (raw, un-encoded) from a cleaned/user frame."""
    X = pd.DataFrame(index=df.index)
    for c in CATEGORICAL:
        X[c] = df[c].astype(str)
    for c in ["quantity", "value", "unit_price", "pack_price", "units_per_pack", "weight_kg"]:
        X[c] = pd.to_numeric(df[c], errors="coerce")
    sched = pd.to_datetime(df["scheduled_date"])
    if "po_sent_date" in df:
        po = pd.to_datetime(df["po_sent_date"], errors="coerce")
    else:
        po = pd.Series(pd.NaT, index=df.index, dtype="datetime64[ns]")
    X["lead_time_days"] = (sched - po).dt.days
    X["lead_time_days"] = X["lead_time_days"].where(X["lead_time_days"].between(0, 900))
    X["sched_month"] = sched.dt.month
    X["sched_dow"] = sched.dt.dayofweek
    X["log_value"] = np.log1p(X["value"].clip(lower=0))
    X["value_per_kg"] = (X["value"] / X["weight_kg"]).replace([np.inf, -np.inf], np.nan)
    for c in HIST_COLS:
        X[c] = pd.to_numeric(df[c], errors="coerce") if c in df else np.nan
    X["weight_missing"] = X["weight_kg"].isna().astype(int)
    X["lead_time_missing"] = X["lead_time_days"].isna().astype(int)
    return X[FEATURES]


def make_preprocessor() -> ColumnTransformer:
    """One-hot encode categoricals (rare levels pooled) and impute+scale numerics."""
    num = Pipeline([("impute", SimpleImputer(strategy="median")), ("scale", StandardScaler())])
    cat = OneHotEncoder(handle_unknown="infrequent_if_exist", min_frequency=10, sparse_output=True)
    return ColumnTransformer(
        [("cat", cat, CATEGORICAL), ("num", num, NUMERIC + FLAGS)],
        sparse_threshold=0.3,
    )
