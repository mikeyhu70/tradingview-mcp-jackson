/**
 * Core news fetcher — uses TradingView News Headlines API.
 * Returns ticker-specific or general market news in ~1s.
 */

const NEWS_URL = 'https://news-headlines.tradingview.com/v2/headlines';
const ARTICLE_BASE = 'https://www.tradingview.com/news';

// Common exchange prefixes to try when none is provided
const EXCHANGE_PREFIXES = ['NASDAQ', 'NYSE', 'AMEX', 'OTC'];

/**
 * Resolve a bare ticker to exchange:ticker format using TV scanner.
 */
async function resolveSymbol(symbol) {
  if (symbol.includes(':')) return symbol;

  // Try each major exchange until we get results
  for (const ex of EXCHANGE_PREFIXES) {
    const candidate = `${ex}:${symbol.toUpperCase()}`;
    const res = await fetch(
      `${NEWS_URL}?symbol=${encodeURIComponent(candidate)}&lang=en&client=web&streaming=false`
    );
    if (res.ok) {
      const j = await res.json();
      if (j.items?.length > 0) return candidate;
    }
  }

  // Fall back to bare symbol (will likely return empty)
  return symbol.toUpperCase();
}

/**
 * Fetch news headlines for a ticker or the general market.
 *
 * @param {object} opts
 * @param {string} [opts.symbol]   - Ticker symbol (e.g. "AAPL" or "NASDAQ:AAPL"). Omit for market news.
 * @param {number} [opts.limit]    - Max headlines to return (default 20, max 200)
 * @param {string} [opts.lang]     - Language code (default "en")
 */
export async function getNews({ symbol, limit = 5, lang = 'en' } = {}) {
  let resolvedSymbol = null;

  if (symbol) {
    resolvedSymbol = await resolveSymbol(symbol);
  }

  const params = new URLSearchParams({ lang, client: 'web', streaming: 'false' });
  if (resolvedSymbol) params.set('symbol', resolvedSymbol);

  const res = await fetch(`${NEWS_URL}?${params}`);
  if (!res.ok) {
    throw new Error(`News API ${res.status}: ${await res.text().catch(() => '')}`);
  }

  const json = await res.json();
  const items = (json.items || []).slice(0, limit);

  return {
    success: true,
    symbol: resolvedSymbol || 'market',
    fetched_at: new Date().toISOString(),
    total_available: json.items?.length || 0,
    returned: items.length,
    news: items.map(item => ({
      title:    item.title,
      source:   item.source,
      published: formatTime(item.published),
      published_ts: item.published,
      url:      `${ARTICLE_BASE}/${item.id}/`,
      related:  (item.relatedSymbols || []).map(s => s.symbol).filter(s => s !== resolvedSymbol),
    })),
  };
}

function formatTime(ts) {
  if (!ts) return null;
  return new Date(ts * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
}
