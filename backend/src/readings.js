// Everything about sensor readings: validate -> save -> check alerts -> query.
import { getThresholds } from './db.js';
import { evaluateReading, syncAlerts, summaryFor, raiseOfflineAlert } from './alerts.js';

// ---------- 1. Validation (never trust data coming from the network) ----------

function toNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  // ESP8266 firmware often sends numbers as text, e.g. "7.25"
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function toBoolean(value) {
  if (value === true || value === 1 || value === '1' || value === 'true') return true;
  if (value === false || value === 0 || value === '0' || value === 'false') return false;
  return null;
}

const round = (n, decimals) => Math.round(n * 10 ** decimals) / 10 ** decimals;

// Returns { reading } when valid, or { errors: [...] } describing every problem.
export function validateReading(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { errors: ['Body must be a JSON object, e.g. {"ph":7.2,"turbidity":3.1,"temperature":24.5}'] };
  }
  const errors = [];

  const ph = toNumber(body.ph);
  if (ph === null || ph < 0 || ph > 14) errors.push('ph must be a number between 0 and 14');

  const turbidity = toNumber(body.turbidity);
  if (turbidity === null || turbidity < 0 || turbidity > 3000) errors.push('turbidity must be a number between 0 and 3000 (NTU)');

  const temperature = toNumber(body.temperature ?? body.temp);
  if (temperature === null || temperature < -55 || temperature > 125) {
    errors.push('temperature must be a number between -55 and 125 (degrees C)');
  }

  let floating = true;
  if (body.floating !== undefined) {
    floating = toBoolean(body.floating);
    if (floating === null) errors.push('floating must be true or false');
  }

  let online = true;
  if (body.online !== undefined) {
    online = toBoolean(body.online);
    if (online === null) errors.push('online must be true or false');
  }

  const optional = (name, min, max) => {
    if (body[name] === undefined || body[name] === null) return null;
    const n = toNumber(body[name]);
    if (n === null || n < min || n > max) errors.push(`${name} must be a number between ${min} and ${max}`);
    return n;
  };
  const pitch = optional('pitch', -180, 180);
  const roll = optional('roll', -180, 180);
  const rssi = optional('rssi', -150, 0);

  if (errors.length) return { errors };
  return {
    reading: {
      ph: round(ph, 2),
      turbidity: round(turbidity, 2),
      temperature: round(temperature, 1),
      floating,
      online,
      pitch,
      roll,
      rssi: rssi === null ? null : Math.round(rssi),
    },
  };
}

// ---------- 2. Saving ----------

// Saves a (validated) reading and updates alerts. Used by BOTH the device endpoint and the simulator.
export function ingestReading(db, reading, { source = 'device', at = new Date() } = {}) {
  const createdAt = at.toISOString();
  const triggered = evaluateReading(reading, getThresholds(db));

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO readings
        (created_at, ph, turbidity, temperature, floating, pitch, roll, online, rssi, source, alert_summary)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      createdAt,
      reading.ph,
      reading.turbidity,
      reading.temperature,
      reading.floating ? 1 : 0,
      reading.pitch ?? null,
      reading.roll ?? null,
      reading.online ? 1 : 0,
      reading.rssi ?? null,
      source,
      summaryFor(triggered),
    );

  const opened = syncAlerts(db, triggered, createdAt);
  return { id: Number(lastInsertRowid), createdAt, alerts: triggered.map((t) => t.code), newAlerts: opened };
}

// ---------- 3. Reading back ----------

export function serializeReading(row) {
  return {
    id: row.id,
    timestamp: row.created_at,
    ph: row.ph,
    turbidity: row.turbidity,
    temperature: row.temperature,
    floating: !!row.floating,
    pitch: row.pitch,
    roll: row.roll,
    online: !!row.online,
    rssi: row.rssi,
    source: row.source,
    alert: row.alert_summary,
  };
}

export function getLatestReadingRow(db) {
  return db.prepare('SELECT * FROM readings ORDER BY id DESC LIMIT 1').get() ?? null;
}

export function listReadingRows(db, { limit = 50, from = null, to = null } = {}) {
  const where = [];
  const args = [];
  if (from) {
    where.push('created_at >= ?');
    args.push(from);
  }
  if (to) {
    where.push('created_at <= ?');
    args.push(to);
  }
  const sql = `SELECT * FROM readings ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT ?`;
  return db.prepare(sql).all(...args, limit);
}

// ---------- 4. Housekeeping ----------

export function pruneOldReadings(db, retentionDays) {
  const cutoff = new Date(Date.now() - retentionDays * 86_400_000).toISOString();
  return Number(db.prepare('DELETE FROM readings WHERE created_at < ?').run(cutoff).changes);
}

// If the device goes silent, no new reading arrives to trigger an alert - so we check the clock.
export function checkDeviceStale(db, offlineAfterSec, now = new Date()) {
  const latest = getLatestReadingRow(db);
  if (!latest) return false;
  const ageSec = (now.getTime() - Date.parse(latest.created_at)) / 1000;
  if (ageSec <= offlineAfterSec) return false;
  return raiseOfflineAlert(db, `No data received for ${Math.round(ageSec)} seconds - device is offline.`, now.toISOString());
}
