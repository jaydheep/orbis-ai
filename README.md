# StockOracle AI

AI-powered stock market predictor. **React** frontend, **Python (FastAPI)** backend, **Google Gemini** for the analysis.

It pulls each stock's **complete price history (from its first trading day to today)**, computes technical and long-term statistics (CAGR, drawdown, volatility, SMA 50/200, RSI, MACD, yearly returns), and asks Gemini for an outlook: which stocks look likely to trend **up**, which look likely to go **down**, and what is trending now. Everything is shown in a dark, glassmorphism dashboard with a full-history chart and a 90-day projection band.

> Educational project. Predictions are model opinions, not financial advice. Nobody can reliably predict markets.

## Features
- Market scanner (India NSE / US): AI picks for **Likely Up**, **Likely Down**, **Trending now**, plus a sortable table
- Deep dive for any Yahoo Finance symbol (`RELIANCE.NS`, `TCS.NS`, `AAPL`, `NVDA`, `^NSEI`...)
- Full-history chart (ALL / 10Y / 5Y / 1Y / 6M, log scale toggle) with projection band
- AI verdict: outlook, confidence, target range, drivers, risks, history insight
- Works without a Gemini key too (falls back to a rule-based technical score)

## Run locally

### Backend
```bash
cd backend
python -m venv .venv && source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
cp .env.example .env        # put your GEMINI_API_KEY in .env
uvicorn app.main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev                 # http://localhost:5173 (proxies /api to :8000)
```

## Deploy
- **Backend (Render)**: New Web Service from this repo, root `backend`, uses `render.yaml`. Add env var `GEMINI_API_KEY`. Set `ALLOWED_ORIGINS` to your Vercel URL.
- **Frontend (Vercel)**: Import repo, root directory `frontend`, framework Vite. Add env var `VITE_API_URL` = your Render backend URL.

**Never commit your API key.** It lives only in `.env` / hosting environment variables.
