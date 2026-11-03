"""Phase 3 - data cleaning and label creation for the SCMS dataset."""
from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd

from .config import COUNTRY_ISO3, LATE_THRESHOLD_DAYS, get_logger

log = get_logger(__name__)

RENAME = {
    "ID": "id",
    "Project Code": "project_code",
    "Country": "country",
    "Managed By": "managed_by",
    "Fulfill Via": "fulfill_via",
    "Vendor INCO Term": "inco_term",
    "Shipment Mode": "shipment_mode",
    "PO Sent to Vendor Date": "po_sent_date",
    "Scheduled Delivery Date": "scheduled_date",
    "Delivered to Client Date": "delivered_date",
    "Product Group": "product_group",
    "Sub Classification": "sub_classification",
    "Vendor": "vendor",
    "Item Description": "item_description",
    "Molecule/Test Type": "molecule",
    "Brand": "brand",
    "Dosage Form": "dosage_form",
    "Unit of Measure (Per Pack)": "units_per_pack",
    "Line Item Quantity": "quantity",
    "Line Item Value": "value",
    "Pack Price": "pack_price",
    "Unit Price": "unit_price",
    "Manufacturing Site": "site",
    "First Line Designation": "first_line",
    "Weight (Kilograms)": "weight_kg",
    "Freight Cost (USD)": "freight_usd",
    "Line Item Insurance (USD)": "insurance_usd",
}


def load_raw(path: Path) -> pd.DataFrame:
    """Read the raw CSV (the file ships with a UTF-8 BOM)."""
    df = pd.read_csv(path, encoding="utf-8-sig")
    df.columns = [c.strip() for c in df.columns]
    log.info("Loaded raw data: %s rows x %s cols", *df.shape)
    return df


def _to_number(series: pd.Series) -> tuple[pd.Series, int]:
    """Coerce to float; text placeholders ('See DN-123...') become NaN."""
    out = pd.to_numeric(series, errors="coerce")
    placeholders = int(series.notna().sum() - out.notna().sum())
    return out, placeholders


def clean(raw: pd.DataFrame) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Clean the raw table and create the delay label.

    Returns the cleaned frame and a data-quality report (for the Methodology page).
    """
    report: dict[str, Any] = {"rows_raw": int(len(raw)), "cols_raw": int(raw.shape[1])}
    df = raw.rename(columns=RENAME).copy()

    # 1. duplicates (ignoring the surrogate ID)
    cols = [c for c in df.columns if c != "id"]
    dups = int(df.duplicated(subset=cols).sum())
    df = df.drop_duplicates(subset=cols).reset_index(drop=True)
    report["duplicates_removed"] = dups

    # 2. dates.  Scheduled/Delivered are d-Mon-yy, PO date is m/d/yy.
    df["scheduled_date"] = pd.to_datetime(df["scheduled_date"], format="%d-%b-%y", errors="coerce")
    df["delivered_date"] = pd.to_datetime(df["delivered_date"], format="%d-%b-%y", errors="coerce")
    df["po_sent_date"] = pd.to_datetime(df["po_sent_date"], format="%m/%d/%y", errors="coerce")
    report["po_date_missing"] = int(df["po_sent_date"].isna().sum())
    before = len(df)
    df = df.dropna(subset=["scheduled_date", "delivered_date"]).reset_index(drop=True)
    report["rows_dropped_bad_dates"] = before - len(df)

    # 3. numeric columns with text placeholders
    placeholders: dict[str, int] = {}
    for col in ["weight_kg", "freight_usd"]:
        df[col], n = _to_number(df[col])
        placeholders[col] = n
    report["text_placeholders_to_nan"] = placeholders
    df["weight_missing"] = df["weight_kg"].isna().astype(int)
    df["freight_missing"] = df["freight_usd"].isna().astype(int)

    # 4. categorical tidy-up
    for col in ["country", "vendor", "site", "fulfill_via", "inco_term", "product_group",
                "sub_classification", "dosage_form", "brand", "managed_by", "first_line"]:
        df[col] = df[col].astype(str).str.strip()
    report["shipment_mode_missing"] = int(df["shipment_mode"].isna().sum())
    df["shipment_mode"] = df["shipment_mode"].fillna("Unknown").astype(str).str.strip()
    df["iso3"] = df["country"].map(COUNTRY_ISO3)

    # 5. delay label
    df["delay_days"] = (df["delivered_date"] - df["scheduled_date"]).dt.days
    df["is_late"] = (df["delay_days"] > LATE_THRESHOLD_DAYS).astype(int)

    # 6. outlier flags (flag, don't drop - extreme orders are real in this domain)
    log_val = np.log1p(df["value"].clip(lower=0))
    q1, q3 = log_val.quantile([0.25, 0.75])
    iqr = q3 - q1
    df["value_outlier"] = ((log_val < q1 - 1.5 * iqr) | (log_val > q3 + 1.5 * iqr)).astype(int)
    report["value_outliers_flagged"] = int(df["value_outlier"].sum())

    # 7. network entities
    df["channel"] = df["fulfill_via"] + " | " + df["shipment_mode"].replace("Unknown", "Mode n/a")
    df["year"] = df["scheduled_date"].dt.year
    df = df.sort_values("scheduled_date", kind="stable").reset_index(drop=True)

    report.update(
        rows_clean=int(len(df)),
        late_rate=round(float(df["is_late"].mean()), 4),
        early_share=round(float((df["delay_days"] < 0).mean()), 4),
        on_time_exact_share=round(float((df["delay_days"] == 0).mean()), 4),
        date_min=str(df["scheduled_date"].min().date()),
        date_max=str(df["scheduled_date"].max().date()),
        countries=int(df["country"].nunique()),
        vendors=int(df["vendor"].nunique()),
        sites=int(df["site"].nunique()),
        missing_after_clean={k: int(v) for k, v in df.isna().sum().items() if v > 0 and k in
                             ("weight_kg", "freight_usd", "po_sent_date", "dosage", "insurance_usd")},
    )
    log.info("Cleaned: %s rows, late rate %.1f%%", len(df), 100 * df["is_late"].mean())
    return df, report
