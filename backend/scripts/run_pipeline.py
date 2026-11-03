"""End-to-end pipeline:  raw CSV -> clean data -> models -> artifacts.

Run from the backend folder:   python scripts/run_pipeline.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import joblib
import numpy as np
import pandas as pd

from core.cleaning import clean, load_raw
from core.config import ARTIFACTS, CLEAN_CSV, DATA_PROCESSED, DATA_RAW, get_logger
from core.features import HistoryLookup, add_history_features, build_features
from core.modeling import chronological_split, train_and_evaluate
from core.network import json_safe

log = get_logger("pipeline")


def make_bands(y: np.ndarray, p: np.ndarray, thr: float) -> list[dict]:
    """Empirical late-rate per score band on the held-out future (a calibration table)."""
    masks = {"Low": p < 0.6 * thr, "Medium": (p >= 0.6 * thr) & (p < thr), "High": p >= thr}
    out = []
    for name, m in masks.items():
        out.append({"band": name, "n": int(m.sum()),
                    "late_rate": float(y[m].mean()) if m.sum() else None})
    return out


def defaults_from(df: pd.DataFrame) -> dict:
    mode = lambda s: s.mode().iloc[0]
    by_pg = {pg: {"sub_classification": mode(g["sub_classification"]), "dosage_form": mode(g["dosage_form"]),
                  "first_line": mode(g["first_line"]), "units_per_pack": float(g["units_per_pack"].median())}
             for pg, g in df.groupby("product_group")}
    ch = df[["fulfill_via", "shipment_mode"]].value_counts()
    return {
        "by_product_group": by_pg,
        "overall": {"sub_classification": mode(df["sub_classification"]), "dosage_form": mode(df["dosage_form"]),
                    "first_line": mode(df["first_line"]), "units_per_pack": float(df["units_per_pack"].median())},
        "channel_options": [[a, b] for (a, b), n in ch.items() if n >= 20 and b != "Unknown"],
    }


def main() -> None:
    ARTIFACTS.mkdir(exist_ok=True)
    DATA_PROCESSED.mkdir(parents=True, exist_ok=True)

    df, quality = clean(load_raw(DATA_RAW))
    pipe, meta, fitted = train_and_evaluate(df)

    dfh = add_history_features(df)
    X = build_features(dfh)
    sp = chronological_split(len(dfh))
    y = dfh["is_late"].to_numpy()
    dfh["pred_prob"] = pipe.predict_proba(X)[:, 1]  # in-sample for the training rows - see docs
    dfh["split"] = "train"
    dfh.loc[dfh.index[sp.val], "split"] = "val"
    dfh.loc[dfh.index[sp.test], "split"] = "test"
    dfh.to_csv(CLEAN_CSV, index=False, compression="gzip")

    thr = meta["threshold"]
    bands = make_bands(y[sp.test], dfh["pred_prob"].to_numpy()[sp.test], thr)
    baseline_row = {c: (float(X[c].median()) if pd.api.types.is_numeric_dtype(X[c]) else X[c].mode().iloc[0])
                    for c in X.columns}
    joblib.dump({
        "pipeline": pipe, "threshold": thr, "lookup": HistoryLookup(df), "bands": bands,
        "defaults": defaults_from(df), "baseline_row": baseline_row, "model_name": meta["best_model"],
    }, ARTIFACTS / "model.joblib")

    meta["bands"] = bands
    (ARTIFACTS / "metrics.json").write_text(json.dumps(json_safe(meta), indent=2))
    (ARTIFACTS / "data_quality.json").write_text(json.dumps(json_safe(quality), indent=2))
    log.info("Artifacts written to %s", ARTIFACTS)
    log.info("Calibration bands on the future test set: %s", bands)


if __name__ == "__main__":
    main()
