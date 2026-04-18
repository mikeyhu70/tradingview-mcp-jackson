---
name: remote-quote
description: Fetch OHLC/price for any ticker without changing the current chart symbol. Use when you need a quick quote on a watchlist name, compare prices across tickers, or check a symbol while the user is focused on a different chart.
---

# Remote Quote (No Chart Change)

Fetch OHLC/volume for any ticker via TradingView's public scanner REST API. The chart symbol stays untouched — perfect for watchlist lookups, multi-symbol comparisons, or peeking at a ticker while the user is working on another chart.

## When to Use

- User asks "what's AAPL doing?" while charting something else.
- You need a price for a symbol inside a larger workflow (risk calc, correlation, news context) without disturbing the user's chart state.
- You want to compare quotes across several tickers quickly — call `quote_get_remote` N times (cheap, one HTTP request each) rather than switching the chart N times.

## When NOT to Use

- If you need **multi-bar historical OHLC** (e.g., last 100 bars). Use `data_get_ohlcv` on the active chart, or `chart_set_symbol` + `data_get_ohlcv` if OK to disturb the chart.
- If you need **real streaming / tick data**. Use the chart's live series.
- If you need **bid/ask/DOM**. Use `depth_get` on the active chart.

## Tool

`quote_get_remote`

Arguments:
- `symbol` (required) — `"AAPL"` or `"NASDAQ:AAPL"`. Bare tickers are auto-resolved against common US exchanges (NASDAQ, NYSE, AMEX, OTC, CBOE) in a single request.
- `market` (optional) — scanner market. Defaults to `"america"`. Use `"crypto"` for crypto, `"forex"` for FX, `"canada"`, `"uk"`, etc. When using non-US markets, supply the fully qualified `EXCHANGE:SYMBOL` (e.g. `BINANCE:BTCUSDT` with `market: "crypto"`).

Returns:
```
{
  success: true,
  symbol: "NASDAQ:AAPL",
  exchange: "NASDAQ",
  name, description, type,
  open, high, low, close, last,
  volume, change, change_abs,
  source: "scanner_rest",
  timestamp
}
```

## Typical Flow

1. User asks for a quote on some ticker X.
2. Call `quote_get_remote({ symbol: "X" })`.
3. Report last, session OHLC, volume, and % change.
4. If `success: false`, retry with a fully qualified `EXCHANGE:SYMBOL`.

## Examples

### Single stock
```
quote_get_remote(symbol: "TSLA")
→ NASDAQ:TSLA, last 248.73, open 245.10, high 250.40, low 244.20, vol 82.3M, +1.48%
```

### Crypto (specify market + exchange)
```
quote_get_remote(symbol: "BINANCE:BTCUSDT", market: "crypto")
```

### Canadian listing
```
quote_get_remote(symbol: "TSX:SHOP", market: "canada")
```

### Multi-symbol comparison
Loop through a list, call the tool per symbol, then build a comparison table:

| Symbol | Last | % Chg | Volume |
|--------|------|-------|--------|
| AAPL   | ...  | ...   | ...    |
| MSFT   | ...  | ...   | ...    |

## Notes

- The underlying `close` field is the **latest session price** (not necessarily a closed bar). During market hours this moves intraday.
- `open/high/low` are current-session values.
- Data comes from the same backend that powers TradingView's Scanner — delay/exchange policies match that feed (typically real-time for most US equities, may be delayed for some futures/international venues).
- Tool does **not** require a live CDP connection or an open TradingView tab — it's a pure REST call.
