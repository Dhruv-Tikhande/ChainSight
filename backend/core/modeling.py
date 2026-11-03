"""Phase 5 - disruption (late-delivery) prediction.

Four models are compared on a CHRONOLOGICAL split (train on the past, test on the
future) because random splits leak time-correlated vendor/lane behaviour.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, average_precision_score, confusion_matrix, f1_score,
                             precision_recall_curve, precision_score, recall_score, roc_auc_score,
                             roc_curve)
from sklearn.model_selection import TimeSeriesSplit
from sklearn.pipeline import Pipeline
from xgboost import XGBClassifier

from .config import RANDOM_STATE, TRAIN_FRAC, VAL_FRAC, get_logger
from .features import (FEATURE_LABELS, FEATURES, add_history_features, build_features,
                       make_preprocessor)

log = get_logger(__name__)


@dataclass
class Split:
    train: np.ndarray
    val: np.ndarray
    test: np.ndarray


def chronological_split(n: int) -> Split:
    """Indices are positional; the frame must already be sorted by scheduled date."""
    i1, i2 = int(n * TRAIN_FRAC), int(n * (TRAIN_FRAC + VAL_FRAC))
    idx = np.arange(n)
    return Split(idx[:i1], idx[i1:i2], idx[i2:])


def candidate_models(pos_weight: float) -> dict[str, Any]:
    return {
        "Logistic Regression": LogisticRegression(max_iter=3000, class_weight="balanced", C=0.5),
        "Random Forest": RandomForestClassifier(
            n_estimators=300, min_samples_leaf=3, class_weight="balanced_subsample",
            n_jobs=-1, random_state=RANDOM_STATE),
        "Gradient Boosting": GradientBoostingClassifier(
            n_estimators=150, max_depth=3, learning_rate=0.05, subsample=0.8,
            min_samples_leaf=30, max_features=0.5, random_state=RANDOM_STATE),
        "XGBoost": XGBClassifier(
            n_estimators=300, max_depth=4, learning_rate=0.05, subsample=0.8,
            colsample_bytree=0.8, scale_pos_weight=pos_weight, eval_metric="logloss",
            random_state=RANDOM_STATE, n_jobs=4),
    }


def _fit(name: str, model: Any, X: pd.DataFrame, y: np.ndarray) -> Pipeline:
    pipe = Pipeline([("prep", make_preprocessor()), ("clf", clone(model))])
    if name == "Gradient Boosting":  # no class_weight arg -> use sample weights
        w = np.where(y == 1, (y == 0).sum() / max((y == 1).sum(), 1), 1.0)
        pipe.fit(X, y, clf__sample_weight=w)
    else:
        pipe.fit(X, y)
    return pipe


def best_f1_threshold(y: np.ndarray, p: np.ndarray) -> float:
    prec, rec, thr = precision_recall_curve(y, p)
    f1 = 2 * prec[:-1] * rec[:-1] / np.clip(prec[:-1] + rec[:-1], 1e-9, None)
    return float(thr[int(np.nanargmax(f1))]) if len(thr) else 0.5


def _metrics(y: np.ndarray, p: np.ndarray, thr: float) -> dict[str, float]:
    yhat = (p >= thr).astype(int)
    return {
        "accuracy": float(accuracy_score(y, yhat)),
        "precision": float(precision_score(y, yhat, zero_division=0)),
        "recall": float(recall_score(y, yhat, zero_division=0)),
        "f1": float(f1_score(y, yhat, zero_division=0)),
        "roc_auc": float(roc_auc_score(y, p)),
        "pr_auc": float(average_precision_score(y, p)),
        "threshold": float(thr),
    }


def _downsample(a: np.ndarray, k: int = 120) -> list[float]:
    if len(a) <= k:
        return [float(x) for x in a]
    idx = np.linspace(0, len(a) - 1, k).astype(int)
    return [float(a[i]) for i in idx]


def train_and_evaluate(df: pd.DataFrame) -> tuple[Pipeline, dict[str, Any], dict[str, Pipeline]]:
    """Fit all candidates, pick the best by validation ROC-AUC, report on the held-out future."""
    df = add_history_features(df)
    X = build_features(df)
    y = df["is_late"].to_numpy()
    sp = chronological_split(len(df))
    pos_weight = float((y[sp.train] == 0).sum() / max((y[sp.train] == 1).sum(), 1))
    results: dict[str, Any] = {}
    fitted: dict[str, Pipeline] = {}

    for name, model in candidate_models(pos_weight).items():
        log.info("Training %s ...", name)
        pipe = _fit(name, model, X.iloc[sp.train], y[sp.train])
        p_val = pipe.predict_proba(X.iloc[sp.val])[:, 1]
        thr = best_f1_threshold(y[sp.val], p_val)
        p_test = pipe.predict_proba(X.iloc[sp.test])[:, 1]
        m = _metrics(y[sp.test], p_test, thr)
        m["val_roc_auc"] = float(roc_auc_score(y[sp.val], p_val))

        # expanding-window CV on the training period (robustness check)
        cv_auc = []
        for tr, te in TimeSeriesSplit(n_splits=4).split(X.iloc[sp.train]):
            if y[sp.train][te].sum() == 0 or y[sp.train][tr].sum() == 0:
                continue
            cv = _fit(name, model, X.iloc[sp.train].iloc[tr], y[sp.train][tr])
            cv_auc.append(roc_auc_score(y[sp.train][te], cv.predict_proba(X.iloc[sp.train].iloc[te])[:, 1]))
        m["cv_auc_mean"] = float(np.mean(cv_auc)) if cv_auc else None
        m["cv_auc_std"] = float(np.std(cv_auc)) if cv_auc else None

        fpr, tpr, _ = roc_curve(y[sp.test], p_test)
        pr, rc, _ = precision_recall_curve(y[sp.test], p_test)
        cm = confusion_matrix(y[sp.test], (p_test >= thr).astype(int), labels=[0, 1])
        results[name] = {
            "metrics": m,
            "roc": {"fpr": _downsample(fpr), "tpr": _downsample(tpr)},
            "pr": {"precision": _downsample(pr), "recall": _downsample(rc)},
            "confusion": cm.tolist(),
        }
        fitted[name] = pipe
        log.info("  %s: test AUC %.3f | F1 %.3f | recall %.3f", name, m["roc_auc"], m["f1"], m["recall"])

    best = max(results, key=lambda k: results[k]["metrics"]["val_roc_auc"])
    log.info("Best model (by validation AUC): %s", best)

    # Permutation importance on the future (test) period, grouped by ORIGINAL feature
    pipe = fitted[best]
    pi = permutation_importance(pipe, X.iloc[sp.test], y[sp.test], scoring="roc_auc",
                                n_repeats=5, random_state=RANDOM_STATE, n_jobs=1)
    importance = sorted(
        [{"feature": f, "label": FEATURE_LABELS.get(f, f), "importance": float(m),
          "std": float(s)} for f, m, s in zip(FEATURES, pi.importances_mean, pi.importances_std)],
        key=lambda d: -d["importance"])

    base_rate = {k: float(y[idx].mean()) for k, idx in
                 {"train": sp.train, "val": sp.val, "test": sp.test}.items()}
    meta = {
        "best_model": best,
        "models": results,
        "importance": importance,
        "split": {
            "train_n": int(len(sp.train)), "val_n": int(len(sp.val)), "test_n": int(len(sp.test)),
            "train_end": str(df["scheduled_date"].iloc[sp.train[-1]].date()),
            "test_start": str(df["scheduled_date"].iloc[sp.test[0]].date()),
            "test_end": str(df["scheduled_date"].iloc[sp.test[-1]].date()),
            "late_rate": base_rate,
        },
        "baseline": {  # a model that always says "on time"
            "accuracy": float(1 - y[sp.test].mean()), "recall": 0.0, "roc_auc": 0.5},
        "threshold": results[best]["metrics"]["threshold"],
        "features": FEATURES,
    }
    return pipe, meta, fitted
