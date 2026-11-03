# API reference

Base URL `http://localhost:8000/api`. Interactive docs (OpenAPI) at `/docs`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/health` | Status, shipment count, node count, model name |
| GET | `/options` | Dropdown values and vendor → site / product / fulfil-via maps |
| GET | `/dashboard` | KPIs, quarterly trend, country, channel, vendor and product tables. Query: `country`, `product_group`, `mode` (pipe-separated lists), `year_from`, `year_to` |
| GET | `/analytics/delay-by/{dim}` | Late rate by `vendor`, `country`, `mode`, `channel`, `product_group`, `incoterm`, `site`, `year`. Query: `min_n`, `top` + filters |
| GET | `/analytics/heatmap` | Late-rate matrix. Query: `rows`, `cols`, `product_group`, `mode` |
| GET | `/analytics/distribution` | Delay histogram, value histogram, lateness severity |
| GET | `/analytics/correlation` | Spearman correlation matrix |
| GET | `/analytics/seasonality` | Year × month late-rate matrix |
| GET | `/network` | Nodes (with metrics and layout positions), edges, graph stats |
| GET | `/network/critical?top=15` | Nodes ranked by criticality |
| GET | `/network/dependency` | Per-country vendor concentration (HHI) |
| POST | `/simulate` | Cascade simulation (below) |
| POST | `/simulate/monte-carlo` | Stress test |
| GET | `/simulate/defaults` | Default θ, surge and failure scale |
| POST | `/predict` | Score one shipment (below) |
| GET | `/predict/template` | CSV template for batch scoring |
| POST | `/predict/batch` | Multipart CSV upload (≤ 5,000 rows) |
| GET | `/models` | Metrics, curves, confusion matrices, importance, calibration bands |
| GET | `/insights` | Findings and recommendations |
| GET | `/methodology` | Data-quality report, split, graph and cascade settings |

## `POST /simulate`

```json
{ "node_id": "V:SCMS from RDC", "theta": 0.5, "surge": 0.5 }
```

Node ids are prefixed by tier: `S:` site, `V:` vendor, `R:` channel, `C:` country. `theta` ∈ [0.05, 1], `surge` ∈ [0, 1].

Response (abridged):

```json
{
  "origin": {"id": "V:SCMS from RDC", "label": "SCMS from RDC", "tier": 1},
  "summary": {"disruption_pct": 0.8136, "value_lost": 1324237301.64, "direct_value": 1085325525.14,
              "cascade_value": 238911776.5, "nodes_failed": 22, "depth": 2,
              "countries_cut_off": 16, "countries_total": 43},
  "fragmentation": {"components_before": 1, "components_after": 4, "largest_share_after": 0.984},
  "rounds": [{"round": 0, "nodes": [...]}, {"round": 1, "nodes": [...]}],
  "degraded": [{"id": "C:Ghana", "lost_share": 0.36}],
  "by_country": [{"country": "Nigeria", "lost_value": 2.9e8, "lost_pct": 0.81, "status": "degraded"}],
  "recovery": {"recoverable_pct": 0.12, "paths": [...]},
  "node_status": {"S:...": {"status": "ok|degraded|failed|origin", "round": -1, "lost_share": 0.0}}
}
```

Errors: `404` unknown node, `422` out-of-range parameters.

## `POST /predict`

```json
{ "country": "Nigeria", "vendor": "Aurobindo Pharma Limited", "site": "Aurobindo Unit III, India",
  "fulfill_via": "Direct Drop", "shipment_mode": "Air", "product_group": "ARV", "inco_term": "EXW",
  "quantity": 20000, "value": 50000, "weight_kg": 1500, "scheduled_date": "2015-06-15", "lead_time_days": 60 }
```

Response: `score` (0–1, a ranking score, not a probability), `band` (Low/Medium/High), `observed_late_rate` (late rate of that band on held-out future data), `flag_late`, `reasons` (effect of each decision group on the score), `what_if` (alternative channels), `track_record`, `warnings`.

## `POST /simulate/monte-carlo`

```json
{ "trials": 500, "stress": 1.0, "theta": 0.5 }
```

Returns mean / median / 90th / 95th percentile loss, probability of more than 10% and 25% loss, a histogram and the top contributors to expected loss.
