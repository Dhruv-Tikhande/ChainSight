# ChainSight
> An enterprise-grade supply chain intelligence platform combining predictive machine learning, graph network cascade simulations, and systemic downstream failure modeling.

---

## 📌 Overview

Global supply chains are non-linear, multi-tiered networks where localized delays trigger complex downstream disruptions. Most conventional logistics analytics systems score shipments in isolation, generating static delay probabilities while remaining blind to structural network dependencies, single points of failure, and cascading starvation effects across multi-tier supplier routes.

**ChainSight** bridges this gap by unifying statistical predictive modeling with graph network theory. Built on the public **USAID Supply Chain Management System (SCMS)** delivery history dataset (10,320 international health commodity shipments across 43 countries, 73 vendors, and 88 manufacturing sites from 2006 to 2015), ChainSight provides an end-to-end analytical framework:

```
┌──────────────────┐       ┌───────────────────────┐       ┌────────────────────────┐
│   USAID SCMS     │  ──►  │   Leak-Free Feature   │  ──►  │  Predictive ML Engine  │
│   Delivery Data  │       │      Engineering      │       │   (Gradient Boosting)  │
└──────────────────┘       └───────────────────────┘       └───────────┬────────────┘
         │                                                             │
         ▼                                                             ▼
┌──────────────────┐       ┌───────────────────────┐       ┌────────────────────────┐
│  4-Tier Supply   │  ──►  │  Downstream Cascade   │  ──►  │ Deterministic Insights │
│  Network Graph   │       │     Failure Engine    │       │   & Recommendations    │
└──────────────────┘       └───────────────────────┘       └────────────────────────┘
```

### 1. Predictive Machine Learning Engine
- **Strict Chronological Splitting:** Uses a rigorous time-based split (70% train / 15% validation / 15% hold-out future test) based on scheduled delivery dates to strictly prevent temporal look-ahead leakage.
- **Dynamic Track-Record Features:** Evaluates historical vendor, lane, and destination reliability metrics exclusively from deliveries completed prior to each shipment's scheduled date.
- **Model Portfolio & Evaluation:** Compares Logistic Regression, Random Forest, Gradient Boosting, and XGBoost. The operational model is selected strictly on validation ROC-AUC and calibrated with decision thresholds tuned on validation F1 score.
- **Occlusion-Based Explainability:** Provides per-shipment feature attribution by systematically evaluating feature groups (Vendor, Country, Site, Channel, Incoterm, Commodity, Pricing, Weight, Lead Time, Seasonality) to identify why a shipment is flagged as high-risk.
- **Empirical Calibration Bands:** Groups risk scores into Low, Medium, and High bands mapped to observed future lateness rates (4% for Low, 20% for Medium, 29% for High).

### 2. Systemic Cascading-Failure Simulator
- **4-Tier Directed Network:** Models 214 nodes and 454 edges across four distinct tiers:
  $$\text{Manufacturing Site (88)} \longrightarrow \text{Vendor (73)} \longrightarrow \text{Fulfilment Channel (10)} \longrightarrow \text{Destination Country (43)}$$
  Edge weights correspond to total order value flow (USD).
- **Downstream Starvation Engine:** Vectorized matrix simulation in NumPy. A node fails when it loses a parameterized threshold $\theta$ (default 50%) of its inbound flow from upstream failed nodes, propagating round-by-round until equilibrium is reached.
- **Network Topology & Vulnerability Metrics:** Calculates Betweenness Centrality, PageRank, Louvain community modularity, articulation points (single points of failure), and post-disruption graph fragmentation into disconnected components.
- **Surge Capacity & Rerouting Plan:** Computes lane-level recovery viability by identifying surviving alternative vendors qualified for the same country and product line up to an adjustable surge capacity limit.
- **Monte Carlo Stress Testing:** Simulates 500 to 800 probabilistic multi-node failure scenarios scaled by node risk and stress multipliers ($p = \text{clip}(0.25 \times \text{risk} \times \text{stress}, 0.002, 0.6)$) to calculate Value-at-Risk (VaR95) and tail-risk distributions.

### 3. Deterministic Heuristic Reporting Engine
ChainSight compiles analytical reports and strategic recommendations using a **100% deterministic, rule-based heuristics engine** implemented in [`backend/core/insights.py`](backend/core/insights.py):
- Aggregates empirical late rates and volume distributions across shipment modes, destinations, and vendor portfolios directly from pandas DataFrames.
- Scans network centrality and simulated cascade impacts to detect critical vulnerabilities (e.g., highlighting that failure of the primary distribution hub disrupts 81% of total network value and cuts off 16 countries).
- Evaluates destination dependency using the Herfindahl-Hirschman Index (HHI) to flag single-vendor vulnerable regions.
- Dynamically generates structured findings (Severity: Critical, Warn, Info) and prioritized recommendations (High, Medium, Low) that are guaranteed to stay synchronized with the underlying dataset and model artifacts without hallucination.

---

## 🖥️ Interactive Module Suite

| Module | Core Capabilities |
|---|---|
| **Command Center** | Executive KPI telemetry, temporal lateness trends, interactive world choropleth map, and multi-dimensional filtering across countries, commodities, shipment modes, and years. |
| **Risk Analytics** | Dimensional delay rankings, Vendor × Destination Country risk heatmaps, delivery lead-time distributions, Spearman correlation matrices, and seasonal vulnerability matrices. |
| **Network Explorer** | Interactive 214-node multi-tier graph visualizer powered by Cytoscape.js; dynamic color-coding by tier, community, or risk; node sizing by value, bridge centrality, or criticality score; articulation point detection. |
| **Disruption Simulator** | Interactive node failure injection. Vectorized matrix propagation with user-tuned failure thresholds ($\theta$) and surge absorption capacities. Round-by-round failure animation, direct vs. cascade financial loss breakdown, cut-off countries, and 800-trial Monte Carlo stress testing. |
| **Risk Predictor** | Real-time shipment scoring with instant occlusion-based decision attribution, channel what-if alternative recommendations, empirical calibration risk bands (Low/Medium/High), and bulk CSV batch scoring (up to 5,000 shipments). |
| **Model Lab** | Rigorous historical benchmarking protocol comparing 4 candidate models against hold-out future data; interactive ROC curves, Precision-Recall curves, confusion matrices, and permutation importance. |
| **Insights** | Dynamic, data-grounded findings and prioritized strategic recommendations compiled deterministically from data, network topology, and simulation results; exportable as Markdown reports or printable briefs. |
| **Methodology** | Deep-dive documentation covering data hygiene, zero-leakage temporal splitting, mathematical cascade formulations, known constraints, and 14 technical viva/interview defenses. |

---

## 🏗️ Architecture & Tech Stack

- **Language / Runtime:** Python 3.11+ (Python 3.12 / 3.13 tested) / Node.js 20+ (Node 22 in Docker)
- **Backend:** FastAPI, Uvicorn, Pydantic v2
- **ML & Data Modeling:** Scikit-Learn, XGBoost, Pandas, NumPy, Joblib
- **Graph & Topology:** NetworkX, SciPy
- **Frontend:** React 19, Vite, Tailwind CSS 4, Cytoscape.js, Plotly.js, Lucide Icons

### Directory Structure
```text
ChainSight/
├── artifacts/                      # Serialized ML artifacts and audit metadata
│   ├── data_quality.json           # Ingestion metrics, missing value audit, outlier logs
│   ├── metrics.json                # Benchmark metrics, ROC/PR curves, permutation importance
│   └── model.joblib                # Trained pipeline, history lookup dictionaries, calibration bands
├── backend/                        # Backend application and core analytical engines
│   ├── app/                        # FastAPI application layer
│   │   ├── analytics.py            # High-performance Pandas aggregation & filtering routines
│   │   ├── main.py                 # Application bootstrap, CORS, lifespan, and SPA routing
│   │   ├── routes.py               # REST API endpoints grouped by analytical domain
│   │   ├── schemas.py              # Pydantic v2 validation models and type definitions
│   │   └── state.py                # In-memory singleton state manager for zero-latency lookups
│   ├── core/                       # Algorithmic modeling and domain logic
│   │   ├── cascade.py              # Vectorized downstream supply-starvation engine & Monte Carlo
│   │   ├── cleaning.py             # Data normalization, date parsing, and leakage guards
│   │   ├── config.py               # Centralized parameters, paths, split thresholds, and constants
│   │   ├── features.py             # Historical track-record extractors & feature preprocessors
│   │   ├── insights.py             # Deterministic rule-based finding and recommendation compiler
│   │   ├── modeling.py             # Temporal cross-validation, 4-model trainer, threshold tuning
│   │   ├── network.py              # 4-tier NetworkX graph builder, centrality, and layout engine
│   │   └── predictor.py            # Real-time scoring, occlusion explanations, and batch processor
│   ├── scripts/                    # Automation utilities
│   │   └── run_pipeline.py         # End-to-end retraining: CSV -> Cleaning -> Models -> Artifacts
│   ├── tests/                      # Verification and regression test suite
│   │   └── test_chainsight.py      # Algorithmic cascade tests, leakage guards, API contract tests
│   └── requirements.txt            # Python backend dependencies
├── data/                           # Data storage tier
│   ├── processed/                  # Cleaned and feature-enriched compressed datasets
│   └── raw/                        # Original SCMS delivery history CSV
├── docs/                           # Architectural blueprints and engineering guides
│   ├── API.md                      # Complete OpenAPI REST endpoint reference
│   ├── ARCHITECTURE.md             # In-depth algorithmic, cascade, and data flow documentation
│   ├── VIVA_AND_INTERVIEW.md       # Technical defense and viva preparation Q&A
│   └── screenshots/                # Application screenshots and architectural diagrams
├── frontend/                       # React 19 client application
│   ├── dist/                       # Precompiled static bundle (served by FastAPI in production)
│   ├── public/                     # Static assets and offline TopoJSON map boundary files
│   ├── src/                        # UI source code
│   │   ├── components/             # Reusable UI primitives, Cytoscape graph canvas, Plotly charts
│   │   ├── lib/                    # API client, number formatters, color tokens, and theme palettes
│   │   ├── pages/                  # 8 domain-specific analytical dashboards
│   │   ├── App.jsx                 # Client-side routing, navigation shell, and theme context
│   │   └── main.jsx                # Application DOM entry point
│   ├── package.json                # Frontend dependencies, scripts, and build metadata
│   └── vite.config.js              # Vite bundler configuration and local API reverse proxy
├── notebooks/                      # Research notebooks
│   └── ChainSight_Analysis.ipynb   # Colab-ready end-to-end exploratory analysis notebook
├── .dockerignore                   # Docker build context exclusions
├── .env.example                    # Example server environment configuration
├── .gitignore                      # Git tracking exclusions
├── docker-compose.yml              # Container composition specification
├── Dockerfile                      # Multi-stage production container build (Node + Python)
├── LICENSE                         # MIT License
├── Makefile                        # Convenient automation commands
└── README.md                       # Master project guide and documentation
```

---

## ⚙️ Environment Variables & Configuration

ChainSight runs completely self-contained on local compute without any external third-party API dependencies or cloud service requirements.

### Optional Server Configuration
If desired, the following optional server parameters can be customized in your environment or via a `.env` file:

- `PORT`: Network port for the FastAPI server (Default: `8000`).
- `HOST`: Network interface to bind the server (Default: `0.0.0.0` or `127.0.0.1`).

### Example `.env` File
```env
# Server Configuration (Optional)
PORT=8000
HOST=0.0.0.0
```

---

## 🚀 Local Development Setup

Follow these steps to run ChainSight locally:

### 1. Clone the Repository
```bash
git clone https://github.com/your-username/ChainSight.git
cd ChainSight
```

### 2. Set Up the Python Virtual Environment & Dependencies
```bash
# Create a dedicated virtual environment
python -m venv venv

# Activate the virtual environment:
# On Windows (Command Prompt / PowerShell):
.\venv\Scripts\activate
# On Linux / macOS:
source venv/bin/activate

# Install backend dependencies
pip install --upgrade pip
pip install -r backend/requirements.txt
```

*(Optional: If you wish to modify or rebuild the frontend UI, install frontend dependencies. A prebuilt production UI is already provided in `frontend/dist/`)*:
```bash
cd frontend
npm install
cd ..
```

### 3. Run the Application

#### Single-Process Production Mode (Fastest & Simplest)
Because the compiled React frontend is pre-packaged in `frontend/dist/`, FastAPI serves both the REST API and the client application from a single process:
```bash
cd backend
uvicorn app.main:app --port 8000
```
- **Web Application:** [`http://localhost:8000`](http://localhost:8000)
- **Interactive OpenAPI Documentation:** [`http://localhost:8000/docs`](http://localhost:8000/docs)

#### Full-Stack Development Mode (With Hot-Reload)
Run the backend and frontend in separate terminals for instant hot module reloading:
```bash
# Terminal 1: Backend ASGI Server
cd backend
uvicorn app.main:app --reload --port 8000

# Terminal 2: Frontend Vite Server
cd frontend
npm run dev
```
- **Frontend Dev URL:** [`http://localhost:5173`](http://localhost:5173) *(Vite automatically proxies `/api` to port `8000`)*
- **Backend API URL:** [`http://localhost:8000`](http://localhost:8000)

#### Docker Containerization
Run the containerized application using Docker Compose:
```bash
docker compose up --build
```
- Access the containerized service at [`http://localhost:8000`](http://localhost:8000).

### 4. Automated Testing
Run the test suite to verify cascade propagation mechanics, leakage prevention constraints, and API contracts:
```bash
cd backend
python -m pytest -q
```

### 5. Pipeline Retraining (Optional)
To retrain the models, regenerate evaluation metrics, and recompute network tables from the raw dataset:
```bash
cd backend
python scripts/run_pipeline.py
```
*(Execution time: ~60 seconds. Updates artifacts in `artifacts/` and `data/processed/`)*

---

## ☁️ Deployment Guide (Render)

Deploying ChainSight to Render is straightforward. Because FastAPI serves the precompiled React single-page application directly, the entire platform runs as a single, resource-efficient Python Web Service without needing a Node runtime in production.

1. **Create a New Web Service:**
   - Log in to your [Render Dashboard](https://dashboard.render.com/).
   - Click **New +** and select **Web Service**.
   - Connect your GitHub repository containing the ChainSight codebase.

2. **Configure Service Settings:**
   - **Name:** `chainsight` (or your preferred service name)
   - **Language / Environment:** `Python`
   - **Region:** Choose your preferred region.
   - **Branch:** `main` (or your deployment branch)
   - **Root Directory:** *(leave blank for repository root)*
   - **Build Command:**
     ```bash
     pip install -r backend/requirements.txt
     ```
   - **Start Command:**
     ```bash
     cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT
     ```

3. **Configure Environment Variables:**
   Under the **Environment Variables** tab on Render, add:
   - `PYTHON_VERSION`: `3.12.8` *(ensures optimal Python runtime compatibility)*

4. **Deploy & Validate:**
   - Click **Create Web Service**.
   - Once build logs display `Application startup complete`, open your Render public URL (`https://chainsight.onrender.com`).
   - Confirm backend health by navigating to `https://chainsight.onrender.com/api/health`.

---

## 📄 License & Attribution

- **License:** Licensed under the [MIT License](LICENSE).
- **Data Attribution:** Built utilizing the public **USAID | DELIVER PROJECT** Supply Chain Management System (SCMS) delivery history dataset (distributed via Kaggle).
- **Engineering & Architecture:** Designed and implemented with clean software engineering, zero-data-leakage protocols, and deterministic cascading-network graph theory.
