"""Central configuration for ChainSight.

Everything tunable lives here so the pipeline, API and notebook agree.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA_RAW = ROOT / "data" / "raw" / "SCMS_Delivery_History_Dataset.csv"
DATA_PROCESSED = ROOT / "data" / "processed"
CLEAN_CSV = DATA_PROCESSED / "shipments_clean.csv.gz"
ARTIFACTS = ROOT / "artifacts"

RANDOM_STATE = 42

# --- label definition -------------------------------------------------------
# A shipment is "late" when it was delivered more than this many days after
# the scheduled delivery date.  0 = late at all.
LATE_THRESHOLD_DAYS = 0

# --- chronological split (by scheduled delivery date) -----------------------
TRAIN_FRAC = 0.70
VAL_FRAC = 0.15  # used only to pick the decision threshold; rest is test

# --- cascade model defaults --------------------------------------------------
# A node fails when it loses at least this share of its inbound value.
DEFAULT_CASCADE_THRESHOLD = 0.5
# Alternative vendors can absorb this fraction of their historical lane volume.
DEFAULT_SURGE_CAPACITY = 0.5
# p(node fails) = BASE_FAILURE_SCALE * node_risk * stress
BASE_FAILURE_SCALE = 0.25


@dataclass(frozen=True)
class Tier:
    index: int
    key: str
    prefix: str
    label: str


TIERS = [
    Tier(0, "site", "S", "Manufacturing site"),
    Tier(1, "vendor", "V", "Vendor"),
    Tier(2, "channel", "R", "Fulfilment channel"),
    Tier(3, "country", "C", "Destination country"),
]

COUNTRY_ISO3 = {
    "Afghanistan": "AFG", "Angola": "AGO", "Belize": "BLZ", "Benin": "BEN",
    "Botswana": "BWA", "Burkina Faso": "BFA", "Burundi": "BDI",
    "Cameroon": "CMR", "Congo, DRC": "COD", "Côte d'Ivoire": "CIV",
    "Dominican Republic": "DOM", "Ethiopia": "ETH", "Ghana": "GHA",
    "Guatemala": "GTM", "Guinea": "GIN", "Guyana": "GUY", "Haiti": "HTI",
    "Kazakhstan": "KAZ", "Kenya": "KEN", "Kyrgyzstan": "KGZ",
    "Lebanon": "LBN", "Lesotho": "LSO", "Liberia": "LBR", "Libya": "LBY",
    "Malawi": "MWI", "Mali": "MLI", "Mozambique": "MOZ", "Namibia": "NAM",
    "Nigeria": "NGA", "Pakistan": "PAK", "Rwanda": "RWA", "Senegal": "SEN",
    "Sierra Leone": "SLE", "South Africa": "ZAF", "South Sudan": "SSD",
    "Sudan": "SDN", "Swaziland": "SWZ", "Tanzania": "TZA", "Togo": "TGO",
    "Uganda": "UGA", "Vietnam": "VNM", "Zambia": "ZMB", "Zimbabwe": "ZWE",
}


def get_logger(name: str) -> logging.Logger:
    """Return a module logger with a single, consistent format."""
    logger = logging.getLogger(name)
    if not logging.getLogger().handlers:
        logging.basicConfig(
            level=logging.INFO,
            format="%(asctime)s | %(levelname)-7s | %(name)s | %(message)s",
            datefmt="%H:%M:%S",
        )
    return logger
