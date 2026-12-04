# NIFTY 50 F&O Frontend

Static HTML/CSS/JS frontend built with Chart.js 4.4.1 (bundled in `vendor/chart.umd.js`), Bricolage Grotesque & Figtree typography, and bespoke SVG illustrations, wired directly to the FastAPI backend (`/api/v1/dashboard`, `/api/v1/ml/sample`, `/api/v1/ml/predict`).

## Local Development

Start the FastAPI backend from the repository root:

```bash
PYTHONPATH=. ./.venv/bin/uvicorn backend.app.main:app --reload --port 8000
```

Serve this static folder on port 3000:

```bash
cd frontend && python3 -m http.server 3000
```

Open `http://localhost:3000`. You can also override the API URL via `?api=http://localhost:8000/api/v1` in the browser query string or edit `config.js`.
