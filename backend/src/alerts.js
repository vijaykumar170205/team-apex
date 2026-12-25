// ALERT LOGIC
// 1. evaluateReading()  - looks at ONE reading and says which limits are crossed (pure function, easy to test)
// 2. syncAlerts()       - opens new alerts, updates ongoing ones, resolves alerts that are back to normal
import { transaction } from './db.js';

// Order matters: the first triggered alert becomes the "summary" shown in the readings table.
const ALERT_DEFS = {
  'ALT-NET-OFFLINE': { category: 'SIM Network Warning', summary: 'SIM Network Warning', severity: 'Critical Alarm' },
  'ALT-PH-LOW': { category: 'High/Low pH Warning', summary: 'Low pH Warning', severity: 'High Warning' },
  'ALT-PH-HIGH': { category: 'High/Low pH Warning', summary: 'High pH Warning', severity: 'High Warning' },
  'ALT-TURB-HIGH': { category: 'High Turbidity Warning', summary: 'High Turbidity Warning', severity: 'Critical Alarm' },
  'ALT-TEMP-HIGH': { category: 'High Temperature Warning', summary: 'High Temperature Warning', severity: 'High Warning' },
  'ALT-FLOAT-TILT': { category: 'Floating Sensor Warning', summary: 'Floating Sensor Warning', severity: 'Critical Alarm' },
};

export const NORMAL_SUMMARY = 'None (Normal)';

function makeAlert(code, message, value = null) {
  const def = ALERT_DEFS[code];
  return { code, category: def.category, severity: def.severity, message, value };
}

export function evaluateReading(reading, limits) {
  const found = [];

  if (!reading.online) {
    found.push(makeAlert('ALT-NET-OFFLINE', 'Device connection lost - no data link to the buoy.'));
  }
  if (reading.ph < limits.ph_min) {
    found.push(makeAlert('ALT-PH-LOW', `pH ${reading.ph.toFixed(2)} is below limit (${limits.ph_min})`, reading.ph));
  } else if (reading.ph > limits.ph_max) {
    found.push(makeAlert('ALT-PH-HIGH', `pH ${reading.ph.toFixed(2)} is above limit (${limits.ph_max})`, reading.ph));
  }
  if (reading.turbidity > limits.turbidity_max) {
    found.push(
      makeAlert(
        'ALT-TURB-HIGH',
        `Turbidity ${reading.turbidity.toFixed(2)} NTU exceeds limit (${limits.turbidity_max})`,
        reading.turbidity,
      ),
    );
  }
  if (reading.temperature > limits.temp_max) {
    found.push(
      makeAlert(
        'ALT-TEMP-HIGH',
        `Water Temp ${reading.temperature.toFixed(1)}°C exceeds threshold (${limits.temp_max}°C)`,
        reading.temperature,
      ),
    );
  }
  if (!reading.floating) {
    const message =
      reading.pitch != null
        ? `Buoy Tilt detected (${reading.pitch}° Pitch)`
        : 'Floating switch is open - buoy is not floating upright';
    found.push(makeAlert('ALT-FLOAT-TILT', message, reading.pitch ?? null));
  }
  return found;
}

export function summaryFor(triggered) {
  return triggered.length ? ALERT_DEFS[triggered[0].code].summary : NORMAL_SUMMARY;
}

// Brings the alerts table in line with what is happening right now.
export function syncAlerts(db, triggered, nowIso) {
  return transaction(db, () => {
    const active = db.prepare("SELECT id, code FROM alerts WHERE status = 'active'").all();
    const activeIdByCode = new Map(active.map((row) => [row.code, row.id]));
    const triggeredCodes = new Set(triggered.map((t) => t.code));

    // Anything active that is no longer triggered has recovered.
    const resolve = db.prepare("UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE id = ?");
    for (const row of active) if (!triggeredCodes.has(row.code)) resolve.run(nowIso, row.id);

    const refresh = db.prepare('UPDATE alerts SET message = ?, value = ? WHERE id = ?');
    const open = db.prepare(
      'INSERT INTO alerts (code, category, message, severity, value, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const opened = [];
    for (const t of triggered) {
      const existingId = activeIdByCode.get(t.code);
      if (existingId) refresh.run(t.message, t.value, existingId);
      else {
        open.run(t.code, t.category, t.message, t.severity, t.value, nowIso);
        opened.push(t.code);
      }
    }
    return opened;
  });
}

// Used by the "watchdog": the device stopped sending data, so raise the offline alert.
export function raiseOfflineAlert(db, message, nowIso) {
  const exists = db.prepare("SELECT 1 FROM alerts WHERE code = 'ALT-NET-OFFLINE' AND status = 'active'").get();
  if (exists) return false;
  const alert = makeAlert('ALT-NET-OFFLINE', message);
  db.prepare('INSERT INTO alerts (code, category, message, severity, value, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(
    alert.code,
    alert.category,
    alert.message,
    alert.severity,
    null,
    nowIso,
  );
  return true;
}

export function serializeAlert(row) {
  return {
    id: row.id,
    code: row.code,
    category: row.category,
    condition: row.message,
    severity: row.severity,
    value: row.value,
    status: row.status,
    acknowledged: !!row.acknowledged,
    acknowledgedBy: row.acknowledged_by,
    acknowledgedAt: row.acknowledged_at,
    timestamp: row.created_at,
    resolvedAt: row.resolved_at,
  };
}
