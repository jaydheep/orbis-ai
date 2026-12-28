import os

import yfinance as yf

# Vercel's filesystem is read-only except /tmp, so keep yfinance's cache there.
os.makedirs("/tmp/yf-cache", exist_ok=True)
yf.set_tz_cache_location("/tmp/yf-cache")

# Importing registers these routes on the shared router that main.py includes.
from . import admin  # noqa: E402,F401
from . import metals  # noqa: E402,F401
from . import hub  # noqa: E402,F401
from . import radar  # noqa: E402,F401
from . import translate  # noqa: E402,F401
from . import assistant  # noqa: E402,F401
from . import voice_api  # noqa: E402,F401
from . import quote  # noqa: E402,F401
from . import notify  # noqa: E402,F401
