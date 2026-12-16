UNIVERSE = {
    "IN": {
        "RELIANCE.NS": "Reliance Industries", "TCS.NS": "Tata Consultancy", "HDFCBANK.NS": "HDFC Bank",
        "INFY.NS": "Infosys", "ICICIBANK.NS": "ICICI Bank", "SBIN.NS": "State Bank of India",
        "BHARTIARTL.NS": "Bharti Airtel", "ITC.NS": "ITC", "LT.NS": "Larsen & Toubro",
        "M&M.NS": "Mahindra & Mahindra", "SUNPHARMA.NS": "Sun Pharma", "MARUTI.NS": "Maruti Suzuki",
        "WIPRO.NS": "Wipro", "TATASTEEL.NS": "Tata Steel", "BAJFINANCE.NS": "Bajaj Finance",
        "HINDUNILVR.NS": "Hindustan Unilever", "ADANIENT.NS": "Adani Enterprises", "ETERNAL.NS": "Eternal (Zomato)",
    },
    "US": {
        "AAPL": "Apple", "MSFT": "Microsoft", "NVDA": "NVIDIA", "GOOGL": "Alphabet", "AMZN": "Amazon",
        "META": "Meta Platforms", "TSLA": "Tesla", "AMD": "AMD", "NFLX": "Netflix", "JPM": "JPMorgan Chase",
        "V": "Visa", "PLTR": "Palantir", "AVGO": "Broadcom", "COST": "Costco", "DIS": "Disney", "UBER": "Uber",
    },
}


def currency_for(symbol: str) -> str:
    s = symbol.upper()
    return "INR" if s.endswith(".NS") or s.endswith(".BO") or s in ("^NSEI", "^BSESN") else "USD"


def name_for(symbol: str) -> str:
    for group in UNIVERSE.values():
        if symbol.upper() in group:
            return group[symbol.upper()]
    return symbol.upper()
