import { z } from 'zod';
import { jsonResult } from './_format.js';
import * as core from '../core/news.js';

export function registerNewsTools(server) {
  server.tool(
    'news_get',
    'Fetch latest news headlines for any ticker from TradingView. Pass just the ticker (e.g. "AAPL") or with exchange (e.g. "NASDAQ:AAPL"). Omit symbol for general market news.',
    {
      symbol: z.string().optional()
        .describe('Ticker symbol e.g. "AAPL", "TSLA", "NASDAQ:NVDA". Omit for general market news.'),
      limit: z.coerce.number().optional()
        .describe('Number of headlines to return (default 5, max 200)'),
      lang: z.string().optional()
        .describe('Language code (default "en")'),
    },
    async ({ symbol, limit, lang }) => {
      try {
        return jsonResult(await core.getNews({ symbol, limit, lang }));
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    },
  );
}
