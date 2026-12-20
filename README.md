# Orbis

**Your world of markets, powered by AI.** React frontend, Python (FastAPI) backend, Google Gemini.

Orbis puts stocks, gold and silver, crypto, the economy, world markets, sectors and AI news in one place, and lets you talk to it. Say "Orbi, open gold" in any language and it opens the screen and explains it.

> Educational project. Predictions are model opinions, not financial advice. Nobody can reliably predict markets.

## What is inside
- **Buy Stocks**: the AI's top picks with price outlook (how high, how low), days and dates to target, month patterns, news and world-event sensitivity, buy zone, target and stop-loss. Researched with Gemini + Google Search, once per checkpoint (30 min after the open, then hourly)
- **Invest Now**: cross-asset radar (stocks, indices, gold, crypto, sectors) ranked by speed and risk with simulated odds and an AI strategist
- **Live Updates**: market updates 30 minutes after the open, then hourly until the close
- **Gold & Silver**: live rates in rupees or dollars, 24K/22K/18K rate card, full history, when it rose and fell
- **Tech & AI, Crypto, Economy, World Markets, Sectors**: live prices, the latest headlines and an AI briefing
- **Order Guide**: Delivery vs Intraday vs MTF explained, with an order planner
- **Voice assistant (Orbi)**: hands-free, understands any language (including Tamil and Tanglish), optional voice lock that answers only your registered voice, opens screens and explains them
- **130+ languages** plus Tanglish, applied to every screen automatically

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

## Deploy (Vercel)
Create two Vercel projects from this repo:
- **Backend**: root directory `backend` (FastAPI). Env vars: `GEMINI_API_KEY`, optional `GEMINI_MODEL`, `GEMINI_GROUNDED_MODEL`, `GOOGLE_TRANSLATE_API_KEY`, `ALLOWED_ORIGINS`
- **Frontend**: root directory `frontend` (Vite). Env var `VITE_API_URL` = the backend URL

**Never commit your API keys.** They live only in `.env` and hosting environment variables.
