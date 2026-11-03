# Architecture

## 1. Data flow

```mermaid
flowchart LR
  A[SCMS_Delivery_History_Dataset.csv] --> B[cleaning.py<br/>dates, placeholders, label]
  B --> C[features.py<br/>leakage-safe track records]
  C --> D[modeling.py<br/>4 models, chronological split]
  D --> E[(artifacts/<br/>model.joblib, metrics.json)]
  B --> F[network.py<br/>4-tier graph + analytics]
  F --> G[cascade.py<br/>cascade, recovery, Monte Carlo]
  E --> H[FastAPI app]
  F --> H
  G --> H
  H --> I[React UI<br/>Plotly + Cytoscape]
```

`scripts/run_pipeline.py` runs A→E and writes `data/processed/shipments_clean.csv.gz` (cleaned rows plus model scores). At start-up the API loads those files and builds the graph in memory (under a second), so simulations run in milliseconds.

## 2. Modules (`backend/core`)

| Module | Responsibility |
|---|---|
| `config.py` | Paths, split fractions, cascade defaults, ISO codes, logging. One place to tune everything. |
| `cleaning.py` | Rename columns, drop duplicates, parse three date formats, turn text placeholders into missing values, create `is_late`, flag outliers, build a data-quality report. |
| `features.py` | Feature lists, `add_history_features` (training), `HistoryLookup` (serving), `make_preprocessor` (one-hot + impute + scale). |
| `modeling.py` | Chronological split, four candidate models, threshold tuning on validation, ROC/PR curves, permutation importance, time-series CV. |
| `network.py` | `SupplyNetwork`: node/edge tables, NetworkX graph, betweenness, PageRank, Louvain, articulation points, per-node simulated impact, criticality score, tiered layout, country dependency (HHI). |
| `cascade.py` | `CascadeEngine`: numpy implementation of the cascade (vectorised), impact accounting, fragmentation, recovery plan, Monte Carlo. |
| `predictor.py` | `DelayPredictor`: scoring, occlusion-based explanations, channel what-ifs, calibration bands, batch scoring. |
| `insights.py` | Turns numbers into findings and recommendations. |

## 3. The graph

Directed, four tiers, 214 nodes and 454 edges:

`Manufacturing site (88) → Vendor (73) → Fulfilment channel (10) → Destination country (43)`

Edge weight = total order value (USD) of shipments that travelled that link. A *channel* is fulfil-via (direct drop or regional distribution centre) combined with shipment mode.

## 4. Cascade engine

State: boolean vector `failed`, flow matrix `F` (edge weights), `in_total[j] = Σ_i F[i,j]`.

```
failed[origin] = True
repeat:
    lost_in   = failed @ F                    # inbound value lost per node
    share     = lost_in / in_total
    new       = (share >= theta) & ~failed & (tier > 0)
    failed   |= new
until no new
```

* **Impact:** shipments whose (site, vendor, channel, country) path contains a failed node. *Direct* = path contains the origin; *cascade* = the remainder.
* **Fragmentation:** connected components of the undirected graph with failed nodes removed (SciPy).
* **Recovery:** for each (country, product group) lane that loses value, surviving vendors with an intact site→vendor→channel path in the same lane can absorb `surge ×` their current lane volume. If none exist the plan lists vendors qualified for that product elsewhere.
* **Monte Carlo:** failure probability `p = clip(0.25 · risk · stress, 0.002, 0.6)` for sites, vendors and channels (countries are demand points). Many scenarios run as one matrix operation.

All parameters (`theta`, `surge`, `stress`) are exposed as sliders in the UI and as request fields in the API.

## 5. Modelling protocol

1. Sort by scheduled date. Train 70% / validation 15% / test 15%.
2. Fit four models on train; choose the **model** by validation ROC-AUC and the **threshold** by validation F1. The test set is never used for any choice.
3. Report accuracy, precision, recall, F1, PR-AUC, ROC-AUC on test, plus expanding-window CV AUC on the training period.
4. Calibration bands (Low < 0.6·threshold ≤ Medium < threshold ≤ High) with observed late rates on the test set.
5. Explanations: permutation importance (global) and occlusion by decision group (per shipment).

## 6. Backend

FastAPI app in `backend/app`: `state.py` loads artifacts once; `routes.py` holds all endpoints; `schemas.py` validates requests with Pydantic; `analytics.py` powers the dashboard filters. In production the same process serves `frontend/dist` with a fallback to `index.html`.

## 7. Frontend

React 19, Vite, Tailwind 4, Plotly (lazy-loaded) for charts, Cytoscape for the graph. `NetworkGraph.jsx` receives pure style functions from each page, so the explorer (colour by tier or community) and the simulator (colour by failure status, round-by-round playback) share one component. World-map outlines are served locally from `public/topojson`, so the app works offline.

## 8. Testing

`backend/tests`: cascade rules on a hand-built toy network (threshold behaviour, country failure, recovery edge case), Monte Carlo bounds, a leakage guard for history features, and API contract tests (validation, 404/422, filters).
