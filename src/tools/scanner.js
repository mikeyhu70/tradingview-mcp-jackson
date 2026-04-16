import { z } from 'zod';
import { jsonResult } from './_format.js';
import * as core from '../core/scanner.js';

export function registerScannerTools(server) {
  server.tool('scanner_run', 
    'Scan multiple symbols against technical criteria and return matching symbols. Iterates through each symbol, applies filters (RSI, MACD, EMA, price, volume, etc.), and returns symbols that match all criteria.',
    {
      symbols: z.array(z.string()).describe('Array of symbols to scan (e.g., ["BTCUSD", "ETHUSD", "AAPL", "TSLA"])'),
      timeframe: z.string().optional().describe('Timeframe to use for scanning (e.g., "60" for 1H, "240" for 4H, "D" for daily). Defaults to current chart timeframe.'),
      criteria: z.object({
        rsi: z.object({
          min: z.number().optional().describe('Minimum RSI value (0-100)'),
          max: z.number().optional().describe('Maximum RSI value (0-100)'),
          above: z.number().optional().describe('RSI must be above this value'),
          below: z.number().optional().describe('RSI must be below this value')
        }).optional().describe('RSI filter criteria'),
        macd: z.object({
          bullish: z.boolean().optional().describe('MACD line above signal line (bullish crossover)'),
          histogram_positive: z.boolean().optional().describe('MACD histogram is positive')
        }).optional().describe('MACD filter criteria'),
        ema: z.object({
          period: z.number().optional().describe('EMA period (e.g., 20, 50, 200). Defaults to any EMA on chart.'),
          above_price: z.boolean().optional().describe('Price must be above EMA (true) or below EMA (false)'),
          min: z.number().optional().describe('Minimum EMA value'),
          max: z.number().optional().describe('Maximum EMA value')
        }).optional().describe('EMA filter criteria'),
        bollinger: z.object({
          near_upper: z.boolean().optional().describe('Price near upper band (true) or lower band (false)'),
          above_middle: z.boolean().optional().describe('Price above middle band (true) or below (false)')
        }).optional().describe('Bollinger Bands filter criteria'),
        price: z.object({
          min: z.number().optional().describe('Minimum price'),
          max: z.number().optional().describe('Maximum price')
        }).optional().describe('Price filter criteria'),
        volume: z.object({
          min_avg: z.number().optional().describe('Minimum average volume')
        }).optional().describe('Volume filter criteria'),
        change_pct: z.object({
          min: z.number().optional().describe('Minimum change % (can be negative)'),
          max: z.number().optional().describe('Maximum change %')
        }).optional().describe('24h change % filter criteria'),
        custom: z.record(z.object({
          min: z.number().optional(),
          max: z.number().optional(),
          equals: z.number().optional(),
          above: z.number().optional(),
          below: z.number().optional()
        })).optional().describe('Custom Pine Script indicator filters (key = indicator name substring)'),
        require_all: z.boolean().optional().describe('If true (default), symbol must match ALL criteria. If false, symbol matches if ANY criterion is met.')
      }).describe('Technical criteria object defining filters to apply'),
      delay_ms: z.number().optional().describe('Delay between symbol switches in milliseconds (default 1500)')
    },
    async ({ symbols, timeframe, criteria, delay_ms }) => {
      try {
        return jsonResult(await core.runScan({ symbols, timeframe, criteria, delay_ms }));
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );

  server.tool('scanner_quick_filter',
    'Quick filter symbols by a single criterion. Simplified interface for common scans like "RSI oversold" or "MACD bullish".',
    {
      symbols: z.array(z.string()).describe('Array of symbols to scan'),
      filter_type: z.enum(['rsi_oversold', 'rsi_overbought', 'macd_bullish', 'macd_bearish', 'above_ema20', 'below_ema20', 'price_gainers', 'price_losers', 'volume_spike']).describe('Pre-defined filter type'),
      timeframe: z.string().optional().describe('Timeframe (e.g., "60", "240", "D")'),
      threshold: z.number().optional().describe('Custom threshold value (uses default if not specified)'),
      limit: z.number().optional().describe('Maximum number of matches to return (default: all)')
    },
    async ({ symbols, filter_type, timeframe, threshold, limit }) => {
      try {
        // Map quick filters to criteria
        const filterMap = {
          rsi_oversold: { rsi: { below: threshold || 30 } },
          rsi_overbought: { rsi: { above: threshold || 70 } },
          macd_bullish: { macd: { bullish: true } },
          macd_bearish: { macd: { bullish: false } },
          above_ema20: { ema: { period: 20, above_price: true } },
          below_ema20: { ema: { period: 20, above_price: false } },
          price_gainers: { change_pct: { min: threshold || 2 } },
          price_losers: { change_pct: { max: threshold || -2 } },
          volume_spike: { volume: { min_avg: threshold || 1000000 } }
        };

        const criteria = filterMap[filter_type];
        if (!criteria) {
          throw new Error(`Unknown filter type: ${filter_type}`);
        }

        const result = await core.runScan({ symbols, timeframe, criteria, delay_ms: 1500 });
        
        if (limit && result.matches.length > limit) {
          result.matches = result.matches.slice(0, limit);
        }
        
        return jsonResult({
          success: true,
          filter_type,
          criteria,
          matches_found: result.matches.length,
          matches: result.matches,
          total_scanned: result.symbols_scanned
        });
      } catch (err) {
        return jsonResult({ success: false, error: err.message }, true);
      }
    }
  );
}
