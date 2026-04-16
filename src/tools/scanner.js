import { z } from 'zod';
import { jsonResult } from './_format.js';
import * as core from '../core/scanner.js';

const FilterSchema = z.object({
  left: z.string().describe('Field name (e.g., "RSI", "close", "EMA21", "BB.lower")'),
  operation: z.enum([
    'greater', 'less', 'equal', 'not_equal',
    'in_range', 'not_in_range',
    'crosses_above', 'crosses_below',
  ]).describe('Comparison operation'),
  right: z.union([
    z.string(),
    z.number(),
    z.array(z.number()).length(2),
  ]).describe('Value to compare against — a number, a field name (e.g., "EMA21"), or a [min, max] pair for in_range'),
});

export function registerScannerTools(server) {
  server.tool(
    'scanner_market',
    'Run a custom market scan against 4000+ US stocks using the TradingView Scanner API. Returns results in ~1 second. Use this for ad-hoc scans with explicit filter criteria.',
    {
      filters: z.array(FilterSchema).describe(
        'Array of filter conditions. Each filter has left (field), operation, and right (value or field). Example: [{"left":"RSI","operation":"less","right":30},{"left":"close","operation":"greater","right":"SMA200"}]'
      ),
      sort_by: z.string().optional().describe('Field to sort results by (default: "RSI")'),
      sort_order: z.enum(['asc', 'desc']).optional().describe('Sort direction (default: "asc")'),
      limit: z.coerce.number().optional().describe('Max results to return (default: 50, max: 200)'),
      market: z.string().optional().describe('Market to scan (default: "america")'),
    },
    async ({ filters, sort_by, sort_order, limit, market }) => {
      try {
        return jsonResult(await core.scan({ filters, sort_by, sort_order, limit, market }));
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );

  server.tool(
    'scanner_preset',
    'Run one of the user\'s named preset scans (Variant A–E). Each preset has pre-built filters targeting a specific setup. For Variant B (watchlist), pass tickers from watchlist_get.',
    {
      preset: z.enum([
        'trend_pullback_ema21',
        'watchlist_ema21_pullback',
        'oversold_bb_bounce',
        'demand_zone_pullback',
        'ema_momentum_cross',
      ]).describe(
        'Preset to run: trend_pullback_ema21 (A), watchlist_ema21_pullback (B), oversold_bb_bounce (C), demand_zone_pullback (D), ema_momentum_cross (E)'
      ),
      tickers: z.array(z.string()).optional().describe(
        'Optional list of tickers to restrict the scan to (e.g., from watchlist_get). Required for Variant B watchlist scans. Format: ["NASDAQ:AAPL", "NYSE:TSLA"] or bare tickers.'
      ),
      limit: z.coerce.number().optional().describe('Max results (default: 50)'),
      min_price: z.coerce.number().optional().describe('Override minimum price filter (e.g., 20 to require price > $20 instead of default)'),
    },
    async ({ preset, tickers, limit, min_price }) => {
      try {
        return jsonResult(await core.scanPreset({ preset, tickers, limit, min_price }));
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );

  server.tool(
    'scanner_presets_list',
    'List all available named preset scans (Variants A–E) with their descriptions and filter summaries.',
    {},
    async () => {
      try {
        return jsonResult(core.listPresets());
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );

  server.tool(
    'news_get',
    'Get recent news headlines for a stock symbol from TradingView. Works standalone — no scan needed. Default 5 headlines, or specify more.',
    {
      symbol: z.string().describe('Stock symbol (e.g., "AAPL", "NVDA", "NASDAQ:TSLA"). Exchange prefix optional.'),
      limit: z.coerce.number().optional().describe('Number of headlines to return (default: 5)'),
    },
    async ({ symbol, limit }) => {
      try {
        return jsonResult(await core.getNews({ symbol, limit }));
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );
}
