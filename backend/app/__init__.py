import os

import yfinance as yf

# Vercel's filesystem is read-only except /tmp, so keep yfinance's cache there.
os.makedirs("/tmp/yf-cache", exist_ok=True)
yf.set_tz_cache_location("/tmp/yf-cache")
