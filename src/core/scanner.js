/**
 * Core scanner and news logic.
 * Uses TradingView Scanner REST API and news headlines API — no CDP required.
 */

const SCANNER_URL = 'https://scanner.tradingview.com/america/scan';
const NEWS_URL = 'https://news-headlines.tradingview.com/headlines/';

const DEFAULT_COLUMNS = [
  'name', 'close', 'change', 'change_abs',
  'RSI', 'volume', 'Recommend.All', 'ADX',
  'EMA8', 'EMA21', 'SMA50', 'SMA200', 'EMA200',
  'BB.lower', 'BB.upper', 'market_cap_basic',
  'exchange', 'description',
];

// Preset definitions — each maps to a named scan variant
const PRESETS = {
  trend_pullback_ema21: {
    name: 'Variant A — Trend Continuation Pullback',
    description: 'ADX>20, RSI<55, price at EMA21 (≤1.5% above), above EMA200, Buy+ analyst (≥0.2), mktcap>$10B, Vol>500K',
    sort_by: 'RSI',
    sort_order: 'asc',
    filters: [
      { left: 'close', operation: 'greater', right: 10 },
      { left: 'market_cap_basic', operation: 'greater', right: 10_000_000_000 },
      { left: 'ADX', operation: 'greater', right: 20 },
      { left: 'RSI', operation: 'less', right: 55 },
      { left: 'close', operation: 'greater', right: 'EMA21' },
      { left: 'close', operation: 'greater', right: 'EMA200' },
      { left: 'Recommend.All', operation: 'greater', right: 0.2 },
      { left: 'volume', operation: 'greater', right: 500_000 },
    ],
    // Post-filter: price must be within 1.5% above EMA21
    post_filter: (row) => {
      const close = row['close'], ema21 = row['EMA21'];
      if (close == null || ema21 == null || ema21 === 0) return true;
      return (close - ema21) / ema21 <= 0.015;
    },
  },

  watchlist_ema21_pullback: {
    name: 'Variant B — Growth/Tech EMA21 Pullback',
    description: 'ADX>20, RSI<65, price at EMA21 (≤2% above), above SMA50/200, Buy+ analyst (≥0.3), mktcap>$5B, Vol>1M',
    sort_by: 'RSI',
    sort_order: 'asc',
    filters: [
      { left: 'close', operation: 'greater', right: 10 },
      { left: 'market_cap_basic', operation: 'greater', right: 5_000_000_000 },
      { left: 'ADX', operation: 'greater', right: 20 },
      { left: 'RSI', operation: 'less', right: 65 },
      { left: 'close', operation: 'greater', right: 'EMA21' },
      { left: 'close', operation: 'greater', right: 'SMA50' },
      { left: 'close', operation: 'greater', right: 'SMA200' },
      { left: 'Recommend.All', operation: 'greater', right: 0.3 },
      { left: 'volume', operation: 'greater', right: 1_000_000 },
    ],
    // Post-filter: price must be within 2% above EMA21
    post_filter: (row) => {
      const close = row['close'], ema21 = row['EMA21'];
      if (close == null || ema21 == null || ema21 === 0) return true;
      return (close - ema21) / ema21 <= 0.02;
    },
  },

  oversold_bb_bounce: {
    name: 'Variant C — Oversold BB Bounce',
    description: 'RSI<40, price within 0–3% above BB lower, Neutral+ analyst, Price>$10, Vol>500K',
    sort_by: 'RSI',
    sort_order: 'asc',
    filters: [
      { left: 'close', operation: 'greater', right: 10 },
      { left: 'RSI', operation: 'less', right: 40 },
      { left: 'close', operation: 'greater', right: 'BB.lower' },
      { left: 'Recommend.All', operation: 'greater', right: -0.1 },
      { left: 'volume', operation: 'greater', right: 500_000 },
    ],
    // Post-filter: price must be within 3% above BB lower
    post_filter: (row) => {
      const close = row['close'], bbLower = row['BB.lower'];
      if (close == null || bbLower == null || bbLower === 0) return true;
      return (close - bbLower) / bbLower <= 0.03;
    },
  },

  demand_zone_pullback: {
    name: 'Variant D — Demand Zone Pullback',
    description: 'RSI 30–50, above SMA50/200, price at BB lower (≤3% above), Buy+ analyst (≥0), mktcap>$5B, Vol>500K',
    sort_by: 'RSI',
    sort_order: 'asc',
    filters: [
      { left: 'close', operation: 'greater', right: 10 },
      { left: 'market_cap_basic', operation: 'greater', right: 5_000_000_000 },
      { left: 'RSI', operation: 'in_range', right: [30, 50] },
      { left: 'close', operation: 'greater', right: 'SMA50' },
      { left: 'close', operation: 'greater', right: 'SMA200' },
      { left: 'close', operation: 'greater', right: 'BB.lower' },
      { left: 'Recommend.All', operation: 'greater', right: 0 },
      { left: 'volume', operation: 'greater', right: 500_000 },
    ],
    // Post-filter: price must be within 3% above BB lower
    post_filter: (row) => {
      const close = row['close'], bbLower = row['BB.lower'];
      if (close == null || bbLower == null || bbLower === 0) return true;
      return (close - bbLower) / bbLower <= 0.03;
    },
  },

  ema_momentum_cross: {
    name: 'Variant E — EMA Momentum Cross',
    description: 'RSI 50-70, above SMA50/200, EMA8 crosses above EMA21, Buy+ analyst (≥0.1), mktcap>$5B, Vol>1M',
    sort_by: 'RSI',
    sort_order: 'asc',
    filters: [
      { left: 'close', operation: 'greater', right: 10 },
      { left: 'market_cap_basic', operation: 'greater', right: 5_000_000_000 },
      { left: 'RSI', operation: 'in_range', right: [50, 70] },
      { left: 'close', operation: 'greater', right: 'SMA50' },
      { left: 'close', operation: 'greater', right: 'SMA200' },
      { left: 'EMA8', operation: 'crosses_above', right: 'EMA21' },
      { left: 'Recommend.All', operation: 'greater', right: 0.1 },
      { left: 'volume', operation: 'greater', right: 1_000_000 },
    ],
  },
};

/**
 * Internal: call the TradingView scanner REST API and parse results.
 */
async function runScan({ filters = [], sort_by = 'RSI', sort_order = 'asc', columns, limit = 50, market = 'america', tickers = null }) {
  const cols = columns || DEFAULT_COLUMNS;

  const body = {
    columns: cols,
    filter: filters,
    sort: { sortBy: sort_by, sortOrder: sort_order },
    range: [0, Math.min(limit, 200)],
    markets: [market],
  };

  // Watchlist-based scan: restrict to specific tickers
  if (tickers && tickers.length > 0) {
    body.symbols = { tickers };
  }

  const res = await fetch(SCANNER_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Scanner API ${res.status}: ${text.slice(0, 200)}`);
  }

  const data = await res.json();

  // Map column array to named object per row
  const rows = (data.data || []).map(item => {
    const row = { symbol: item.s };
    cols.forEach((col, i) => { row[col] = item.d[i]; });
    return row;
  });

  return {
    success: true,
    scanned_total: data.totalCount || 0,
    returned: rows.length,
    rows,
    timestamp: new Date().toISOString(),
  };
}

/**
 * Run a custom scan with arbitrary filters.
 */
export async function scan({ filters, sort_by, sort_order, columns, limit, market, tickers } = {}) {
  return runScan({ filters, sort_by, sort_order, columns, limit, market, tickers });
}

/**
 * Run one of the named preset scans.
 * @param {string} preset - preset key (e.g., 'trend_pullback_ema21')
 * @param {string[]} [tickers] - optional list of tickers (for watchlist-based presets)
 * @param {number} [limit=50] - max results
 * @param {number} [min_price] - override the minimum price filter
 */
export async function scanPreset({ preset, tickers, limit = 50, min_price } = {}) {
  const def = PRESETS[preset];
  if (!def) {
    throw new Error(`Unknown preset: "${preset}". Available: ${Object.keys(PRESETS).join(', ')}`);
  }

  let filters = [...def.filters];

  // Allow min_price override (replaces the static close > N filter)
  if (min_price !== undefined) {
    filters = filters.filter(f => !(f.left === 'close' && typeof f.right === 'number'));
    filters.unshift({ left: 'close', operation: 'greater', right: min_price });
  }

  // Fetch extra rows so post-filtering doesn't leave too few results
  const fetchLimit = def.post_filter ? Math.min(limit * 4, 200) : limit;

  const result = await runScan({
    filters,
    sort_by: def.sort_by || 'RSI',
    sort_order: def.sort_order || 'asc',
    limit: fetchLimit,
    tickers,
  });

  // Apply post-filter (e.g., within 3% of EMA21) and trim to limit
  let rows = result.rows;
  if (def.post_filter) {
    rows = rows.filter(def.post_filter).slice(0, limit);
  }

  return {
    success: true,
    preset,
    preset_name: def.name,
    preset_description: def.description,
    scanned_total: result.scanned_total,
    returned: rows.length,
    rows,
    timestamp: result.timestamp,
  };
}

/**
 * List all available preset scans.
 */
export function listPresets() {
  return {
    success: true,
    presets: Object.entries(PRESETS).map(([key, def]) => ({
      preset: key,
      name: def.name,
      description: def.description,
    })),
  };
}

/**
 * Fetch news headlines for a symbol from TradingView.
 * Tries EXCHANGE:SYMBOL, then bare symbol, then common exchange prefixes.
 */
export async function getNews({ symbol, limit = 5 } = {}) {
  // Build candidate queries — prefer full EXCHANGE:SYMBOL format
  const queries = [];
  if (symbol.includes(':')) {
    queries.push(symbol);
  } else {
    // Try common exchanges in order of likelihood
    queries.push(
      `NASDAQ:${symbol}`,
      `NYSE:${symbol}`,
      `AMEX:${symbol}`,
      symbol,
    );
  }

  for (const q of queries) {
    try {
      const url = `${NEWS_URL}?symbol=${encodeURIComponent(q)}&client=web&lang=en&limit=${limit}`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36',
        },
      });
      if (!res.ok) continue;

      const data = await res.json();
      const items = Array.isArray(data) ? data : (data.items || data.headlines || []);
      if (!Array.isArray(items) || items.length === 0) continue;

      return {
        success: true,
        symbol: q,
        count: items.length,
        headlines: items.slice(0, limit).map(item => ({
          title: item.title || item.headline || item.name || '',
          source: item.source || item.provider || item.published_by || '',
          published: item.published || item.published_at || item.time || '',
          url: item.link || item.url || '',
        })),
      };
    } catch { /* try next candidate */ }
  }

  return {
    success: false,
    symbol,
    error: 'No headlines found',
    headlines: [],
  };
}
