.PHONY: setup pipeline api ui test build

setup:            ## install backend + frontend dependencies
	cd backend && pip install -r requirements.txt
	cd frontend && npm install

pipeline:         ## raw CSV -> cleaned data, models, artifacts (about 1 minute)
	cd backend && python scripts/run_pipeline.py

api:              ## start the FastAPI server on :8000
	cd backend && uvicorn app.main:app --reload --port 8000

ui:               ## start the React dev server on :5173 (proxies /api to :8000)
	cd frontend && npm run dev

test:
	cd backend && pytest -q

build:            ## production build of the UI; the API then serves it on :8000
	cd frontend && npm run build
