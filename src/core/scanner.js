/**
 * Core scanner logic for technical criteria-based symbol scanning.
 * Iterates through symbols, applies technical filters, returns matches.
 */
import { evaluate, evaluateAsync } from '../connection.js';
import { waitForChartReady } from '../wait.js';
import * as chart from './chart.js';
import * as data from './data.js';

/**
 * Scan symbols against technical criteria and return matches.
 * 
 * Criteria format:
 * {
 *   rsi: { min: 30, max: 70 },
 *   ema20: { above_price: true },
 *   macd: { bullish: true },
 *   price: { min: 100, max: 500 },
 *   volume: { min_avg: 1000000 }
 * }
 */
export async function runScan({ symbols, timeframe, criteria, delay_ms }) {
  const delay = delay_ms || 1500;
  const results = [];
  const matches = [];

  // Save current chart state
  let originalSymbol, originalTimeframe;
  try {
    const currentState = await chart.getState();
    originalSymbol = currentState.symbol;
    originalTimeframe = currentState.resolution;
  } catch (_) {}

  for (const symbol of symbols) {
    try {
      // Set symbol and timeframe
      await chart.setSymbol({ symbol });
      await new Promise(r => setTimeout(r, delay));
      
      if (timeframe) {
        await chart.setTimeframe({ timeframe });
        await new Promise(r => setTimeout(r, delay));
      }

      // Gather data
      const [state, indicators, quote, ohlcv] = await Promise.all([
        chart.getState(),
        data.getStudyValues(),
        data.getQuote({}),
        data.getOhlcv({ count: 50, summary: true })
      ]);

      const symbolData = {
        symbol,
        timeframe: state.resolution,
        price: quote,
        indicators,
        ohlcv,
        state
      };

      // Evaluate criteria
      const matchResult = evaluateCriteria(symbolData, criteria);
      
      results.push({
        symbol,
        matched: matchResult.matched,
        matches: matchResult.matches,
        fails: matchResult.fails,
        data: symbolData
      });

      if (matchResult.matched) {
        matches.push({
          symbol,
          matches: matchResult.matches,
          price: quote.last,
          change_pct: quote.change_percent,
          indicators: extractRelevantIndicators(indicators, criteria)
        });
      }
    } catch (err) {
      results.push({ symbol, error: err.message, matched: false });
    }
  }

  // Restore original chart state
  if (originalSymbol) {
    try {
      await chart.setSymbol({ symbol: originalSymbol });
      if (originalTimeframe) {
        await chart.setTimeframe({ timeframe: originalTimeframe });
      }
    } catch (_) {}
  }

  return {
    success: true,
    scan_time: new Date().toISOString(),
    criteria,
    symbols_scanned: symbols.length,
    matches_found: matches.length,
    scan_results: results,
    matches: matches.sort((a, b) => (b.change_pct || 0) - (a.change_pct || 0))
  };
}

/**
 * Evaluate a symbol's data against the criteria object.
 * Returns { matched: boolean, matches: [], fails: [] }
 */
function evaluateCriteria(symbolData, criteria) {
  const matches = [];
  const fails = [];

  if (!criteria || Object.keys(criteria).length === 0) {
    return { matched: true, matches: ['no criteria specified'], fails: [] };
  }

  // RSI criteria
  if (criteria.rsi) {
    const rsi = findIndicatorValue(symbolData.indicators, 'RSI', 'RSI');
    if (rsi !== null) {
      const { min, max, above, below } = criteria.rsi;
      let rsiMatch = true;
      
      if (min !== undefined && rsi < min) rsiMatch = false;
      if (max !== undefined && rsi > max) rsiMatch = false;
      if (above !== undefined && rsi <= above) rsiMatch = false;
      if (below !== undefined && rsi >= below) rsiMatch = false;
      
      if (rsiMatch) {
        matches.push(`RSI: ${rsi.toFixed(1)}`);
      } else {
        fails.push(`RSI: ${rsi.toFixed(1)} (required: ${formatRange(criteria.rsi)})`);
      }
    } else {
      fails.push('RSI: not available');
    }
  }

  // MACD criteria
  if (criteria.macd) {
    const macdLine = findIndicatorValue(symbolData.indicators, 'MACD', 'MACD');
    const signalLine = findIndicatorValue(symbolData.indicators, 'MACD', 'Signal');
    const histogram = findIndicatorValue(symbolData.indicators, 'MACD', 'Histogram');
    
    if (criteria.macd.bullish !== undefined) {
      const isBullish = macdLine !== null && signalLine !== null && macdLine > signalLine;
      if (isBullish === criteria.macd.bullish) {
        matches.push(`MACD: ${isBullish ? 'bullish' : 'bearish'} crossover`);
      } else {
        fails.push(`MACD: ${isBullish ? 'bullish' : 'bearish'} (required: ${criteria.macd.bullish ? 'bullish' : 'bearish'})`);
      }
    }
    
    if (criteria.macd.histogram_positive !== undefined) {
      const isPositive = histogram !== null && histogram > 0;
      if (isPositive === criteria.macd.histogram_positive) {
        matches.push(`MACD histogram: ${isPositive ? 'positive' : 'negative'}`);
      } else {
        fails.push(`MACD histogram: ${isPositive ? 'positive' : 'negative'}`);
      }
    }
  }

  // EMA criteria
  if (criteria.ema) {
    const emaKey = criteria.ema.period ? `EMA${criteria.ema.period}` : 'EMA';
    const emaValue = findIndicatorValue(symbolData.indicators, emaKey, 'Plot') ||
                     findIndicatorValue(symbolData.indicators, 'Moving Average Exponential', 'Plot');
    const price = symbolData.price?.last;
    
    if (emaValue !== null && price !== undefined) {
      if (criteria.ema.above_price !== undefined) {
        const above = price > emaValue;
        if (above === criteria.ema.above_price) {
          matches.push(`Price ${above ? 'above' : 'below'} EMA${criteria.ema.period || ''}: ${emaValue.toFixed(2)}`);
        } else {
          fails.push(`Price ${above ? 'above' : 'below'} EMA (required: ${criteria.ema.above_price ? 'above' : 'below'})`);
        }
      }
      if (criteria.ema.min !== undefined && emaValue < criteria.ema.min) {
        fails.push(`EMA value ${emaValue.toFixed(2)} below min ${criteria.ema.min}`);
      } else if (criteria.ema.max !== undefined && emaValue > criteria.ema.max) {
        fails.push(`EMA value ${emaValue.toFixed(2)} above max ${criteria.ema.max}`);
      } else if (criteria.ema.min !== undefined || criteria.ema.max !== undefined) {
        matches.push(`EMA: ${emaValue.toFixed(2)}`);
      }
    } else {
      fails.push('EMA: not available');
    }
  }

  // Bollinger Bands criteria
  if (criteria.bollinger) {
    const upper = findIndicatorValue(symbolData.indicators, 'Bollinger Bands', 'Upper');
    const lower = findIndicatorValue(symbolData.indicators, 'Bollinger Bands', 'Lower');
    const middle = findIndicatorValue(symbolData.indicators, 'Bollinger Bands', 'Basis');
    const price = symbolData.price?.last;
    
    if (upper !== null && lower !== null && price !== undefined) {
      if (criteria.bollinger.near_upper !== undefined) {
        const distToUpper = Math.abs(price - upper) / upper;
        const distToLower = Math.abs(price - lower) / lower;
        const nearUpper = distToUpper < distToLower;
        if (nearUpper === criteria.bollinger.near_upper) {
          matches.push(`Price near Bollinger ${nearUpper ? 'Upper' : 'Lower'}`);
        } else {
          fails.push(`Price position vs Bollinger Bands`);
        }
      }
      if (criteria.bollinger.above_middle !== undefined) {
        const aboveMiddle = price > middle;
        if (aboveMiddle === criteria.bollinger.above_middle) {
          matches.push(`Price ${aboveMiddle ? 'above' : 'below'} Bollinger Middle`);
        } else {
          fails.push(`Price vs Bollinger Middle`);
        }
      }
    }
  }

  // Price criteria
  if (criteria.price) {
    const price = symbolData.price?.last;
    if (price !== undefined) {
      let priceMatch = true;
      if (criteria.price.min !== undefined && price < criteria.price.min) priceMatch = false;
      if (criteria.price.max !== undefined && price > criteria.price.max) priceMatch = false;
      
      if (priceMatch) {
        matches.push(`Price: ${price.toFixed(2)}`);
      } else {
        fails.push(`Price: ${price.toFixed(2)} (required: ${formatRange(criteria.price)})`);
      }
    }
  }

  // Volume criteria
  if (criteria.volume) {
    const avgVolume = symbolData.ohlcv?.avg_volume;
    if (avgVolume !== undefined && criteria.volume.min_avg !== undefined) {
      if (avgVolume >= criteria.volume.min_avg) {
        matches.push(`Avg Volume: ${formatNumber(avgVolume)}`);
      } else {
        fails.push(`Avg Volume: ${formatNumber(avgVolume)} (required: >= ${formatNumber(criteria.volume.min_avg)})`);
      }
    }
  }

  // Change % criteria
  if (criteria.change_pct) {
    const change = symbolData.price?.change_percent;
    if (change !== undefined) {
      let changeMatch = true;
      if (criteria.change_pct.min !== undefined && change < criteria.change_pct.min) changeMatch = false;
      if (criteria.change_pct.max !== undefined && change > criteria.change_pct.max) changeMatch = false;
      
      if (changeMatch) {
        matches.push(`Change: ${change >= 0 ? '+' : ''}${change.toFixed(2)}%`);
      } else {
        fails.push(`Change: ${change.toFixed(2)}% (required: ${formatRange(criteria.change_pct)})`);
      }
    }
  }

  // Custom indicator criteria (for Pine Script indicators with plot values)
  if (criteria.custom) {
    for (const [indicatorName, conditions] of Object.entries(criteria.custom)) {
      const value = findIndicatorValue(symbolData.indicators, indicatorName, null);
      if (value !== null) {
        let customMatch = true;
        let matchDesc = [];
        
        if (conditions.min !== undefined && value < conditions.min) customMatch = false;
        if (conditions.max !== undefined && value > conditions.max) customMatch = false;
        if (conditions.equals !== undefined && value !== conditions.equals) customMatch = false;
        if (conditions.above !== undefined && value <= conditions.above) customMatch = false;
        if (conditions.below !== undefined && value >= conditions.below) customMatch = false;
        
        if (customMatch) {
          matches.push(`${indicatorName}: ${value}`);
        } else {
          fails.push(`${indicatorName}: ${value} (failed conditions)`);
        }
      } else {
        fails.push(`${indicatorName}: not found`);
      }
    }
  }

  // A symbol matches if it has at least one match and no fails
  // OR if require_all is false, it matches if it has any matches
  const requireAll = criteria.require_all !== false;
  const matched = requireAll 
    ? (fails.length === 0 && matches.length > 0)
    : (matches.length > 0);

  return { matched, matches, fails };
}

/**
 * Find an indicator value from the study values structure.
 */
function findIndicatorValue(indicators, studyName, plotName) {
  if (!indicators || !indicators.studies) return null;
  
  for (const study of indicators.studies) {
    const name = study.name || study.study || '';
    if (name.toLowerCase().includes(studyName.toLowerCase())) {
      if (!plotName) {
        // Return first available value
        const values = study.values || study.value;
        if (typeof values === 'number') return values;
        if (Array.isArray(values) && values.length > 0) return values[0];
        return null;
      }
      
      const values = study.values || {};
      for (const [key, val] of Object.entries(values)) {
        if (key.toLowerCase().includes(plotName.toLowerCase()) && typeof val === 'number') {
          return val;
        }
      }
      
      // Try direct value access
      if (study.value !== undefined && typeof study.value === 'number') {
        return study.value;
      }
    }
  }
  return null;
}

/**
 * Extract relevant indicators for matched symbols.
 */
function extractRelevantIndicators(indicators, criteria) {
  const relevant = {};
  
  if (criteria.rsi) {
    const rsi = findIndicatorValue(indicators, 'RSI', 'RSI');
    if (rsi !== null) relevant.rsi = rsi.toFixed(1);
  }
  
  if (criteria.macd) {
    const macd = findIndicatorValue(indicators, 'MACD', 'MACD');
    const signal = findIndicatorValue(indicators, 'MACD', 'Signal');
    if (macd !== null) relevant.macd = macd.toFixed(3);
    if (signal !== null) relevant.signal = signal.toFixed(3);
  }
  
  if (criteria.ema) {
    const ema = findIndicatorValue(indicators, 'EMA', 'Plot') ||
                findIndicatorValue(indicators, 'Moving Average Exponential', 'Plot');
    if (ema !== null) relevant.ema = ema.toFixed(2);
  }
  
  if (criteria.bollinger) {
    const upper = findIndicatorValue(indicators, 'Bollinger Bands', 'Upper');
    const lower = findIndicatorValue(indicators, 'Bollinger Bands', 'Lower');
    if (upper !== null) relevant.bb_upper = upper.toFixed(2);
    if (lower !== null) relevant.bb_lower = lower.toFixed(2);
  }
  
  return relevant;
}

/**
 * Format a range object for display.
 */
function formatRange(range) {
  const parts = [];
  if (range.min !== undefined) parts.push(`>= ${range.min}`);
  if (range.max !== undefined) parts.push(`<= ${range.max}`);
  if (range.above !== undefined) parts.push(`> ${range.above}`);
  if (range.below !== undefined) parts.push(`< ${range.below}`);
  return parts.join(', ') || 'any';
}

/**
 * Format large numbers.
 */
function formatNumber(num) {
  if (num >= 1e9) return (num / 1e9).toFixed(2) + 'B';
  if (num >= 1e6) return (num / 1e6).toFixed(2) + 'M';
  if (num >= 1e3) return (num / 1e3).toFixed(2) + 'K';
  return num.toString();
}
