/**
 * Core alert logic.
 */
import { evaluate, evaluateAsync } from '../connection.js';

export async function create({ condition, price, message }) {
  // Use TradingView's pricealerts REST API directly — DOM dialog is unreliable
  // because TradingView's internal store ignores React state / DOM value changes.
  const result = await evaluateAsync(`
    (function() {
      // Get current chart symbol and resolution from TradingView internal API
      var chartWidget = window.TradingViewApi._activeChartWidgetWV.value();
      var symbolObj = chartWidget ? chartWidget.symbol() : null;
      var resolution = chartWidget ? chartWidget.resolution() : '1';
      var symbolStr = '';
      if (symbolObj) {
        try {
          symbolStr = JSON.stringify({
            adjustment: 'splits',
            'currency-id': 'USD',
            session: 'regular',
            symbol: symbolObj
          });
        } catch(e) { symbolStr = symbolObj; }
      }

      var condType = 'cross';
      if (${JSON.stringify(condition)} === 'greater_than') condType = 'crossing_above';
      else if (${JSON.stringify(condition)} === 'less_than') condType = 'crossing_below';
      else if (${JSON.stringify(condition)} === 'crossing') condType = 'cross';

      var payload = {
        symbol: '=' + symbolStr,
        resolution: resolution,
        message: ${JSON.stringify(message || '')} || (symbolObj + ' Crossing ' + ${JSON.stringify(String(price))}),
        sound_file: null,
        sound_duration: 0,
        popup: false,
        expiration: null,
        auto_deactivate: true,
        email: true,
        sms_over_email: false,
        mobile_push: true,
        web_hook: null,
        name: null,
        conditions: [{
          type: condType,
          frequency: 'on_first_fire',
          series: [{ type: 'barset' }, { type: 'value', value: ${JSON.stringify(Number(price))} }],
          resolution: resolution
        }],
        active: true
      };

      payload.ignore_warnings = true;

      return fetch('https://pricealerts.tradingview.com/create_alert?maintenance_unset_reason=initial_operated', {
        method: 'POST',
        credentials: 'include',
        body: JSON.stringify({ payload: payload })
      })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.s === 'ok') return { success: true, alert_id: data.r?.alert_id, price: ${JSON.stringify(Number(price))}, condition: condType };
        return { success: false, error: data.errmsg || 'Unknown error' };
      })
      .catch(function(e) { return { success: false, error: e.message }; });
    })()
  `);

  return {
    success: result?.success || false,
    price: Number(price),
    condition,
    message: message || '(none)',
    alert_id: result?.alert_id,
    source: 'rest_api',
    error: result?.error
  };
}

export async function list() {
  // Use pricealerts REST API — returns structured data with alert_id, symbol, price, conditions
  const result = await evaluateAsync(`
    fetch('https://pricealerts.tradingview.com/list_alerts', { credentials: 'include' })
      .then(function(r) { return r.json(); })
      .then(function(data) {
        if (data.s !== 'ok' || !Array.isArray(data.r)) return { alerts: [], error: data.errmsg || 'Unexpected response' };
        return {
          alerts: data.r.map(function(a) {
            var sym = '';
            try { sym = JSON.parse(a.symbol.replace(/^=/, '')).symbol || a.symbol; } catch(e) { sym = a.symbol; }
            return {
              alert_id: a.alert_id,
              symbol: sym,
              type: a.type,
              message: a.message,
              active: a.active,
              condition: a.condition,
              resolution: a.resolution,
              created: a.create_time,
              last_fired: a.last_fire_time,
              expiration: a.expiration,
            };
          })
        };
      })
      .catch(function(e) { return { alerts: [], error: e.message }; })
  `);
  return { success: true, alert_count: result?.alerts?.length || 0, source: 'internal_api', alerts: result?.alerts || [], error: result?.error };
}

export async function deleteAlerts({ delete_all, alert_id }) {
  if (alert_id) {
    // Use TradingView's pricealerts REST API to delete a specific alert
    const result = await evaluateAsync(`
      (function() {
        return fetch('https://pricealerts.tradingview.com/delete_alert', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: ${JSON.stringify(String(alert_id))} })
        })
        .then(function(r) { return r.json(); })
        .then(function(data) {
          if (data.s === 'ok') return { success: true, deleted_id: ${JSON.stringify(String(alert_id))} };
          return { success: false, error: data.errmsg || 'Delete failed' };
        })
        .catch(function(e) { return { success: false, error: e.message }; });
      })()
    `);
    return { success: result?.success || false, deleted_id: alert_id, source: 'rest_api', error: result?.error };
  }

  if (delete_all) {
    const result = await evaluate(`
      (function() {
        var alertBtn = document.querySelector('[data-name="alerts"]');
        if (alertBtn) alertBtn.click();
        var header = document.querySelector('[data-name="alerts"]');
        if (header) {
          header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 100, clientY: 100 }));
          return { context_menu_opened: true };
        }
        return { context_menu_opened: false };
      })()
    `);
    return { success: true, note: 'Alert deletion requires manual confirmation in the context menu.', context_menu_opened: result?.context_menu_opened || false, source: 'dom_fallback' };
  }
  throw new Error('Must provide either alert_id or delete_all: true.');
}
