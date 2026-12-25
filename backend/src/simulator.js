// DEMO DATA GENERATOR
// Your project is built in Tinkercad, which cannot reach the internet - so this module plays the role
// of the ESP8266: it produces realistic readings and feeds them through the SAME code path as a real device.
// It is a server-side port of the old tickTelemetry() that used to live in the browser.
import { getLatestReadingRow, ingestReading } from './readings.js';

export const SIMULATION_MODES = ['normal', 'acidic_ph', 'high_turbidity', 'high_temp', 'tilt', 'network_drop'];

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const wobble = (amount) => (Math.random() * 2 - 1) * amount; // random number in [-amount, +amount]
const between = (min, max) => min + Math.random() * (max - min);

// Pure function: given the previous values and a mode, produce the next reading.
export function nextReading(mode, previous) {
  const prev = previous ?? { ph: 7.42, turbidity: 4.18, temperature: 24.6 };
  const reading = {
    ph: prev.ph,
    turbidity: prev.turbidity,
    temperature: prev.temperature,
    floating: true,
    online: true,
    pitch: Number(between(0, 2).toFixed(1)),
    roll: Number(between(0, 1.5).toFixed(1)),
    rssi: Math.round(-68 + wobble(4)),
  };

  switch (mode) {
    case 'normal':
      reading.ph = clamp(prev.ph + wobble(0.04), 6.6, 8.2);
      reading.turbidity = clamp(prev.turbidity + wobble(0.2), 1.5, 6.5);
      reading.temperature = clamp(prev.temperature + wobble(0.1), 20, 27);
      break;
    case 'acidic_ph':
      reading.ph = Math.max(5.2, prev.ph - 0.3);
      break;
    case 'high_turbidity':
      reading.turbidity = Math.min(18.5, prev.turbidity + 1.2);
      break;
    case 'high_temp':
      reading.temperature = Math.min(34.8, prev.temperature + 0.8);
      break;
    case 'tilt':
      reading.floating = false;
      reading.pitch = Number(between(35, 43).toFixed(1));
      reading.roll = Number(between(22, 28).toFixed(1));
      break;
    case 'network_drop':
      reading.online = false;
      break;
  }

  reading.ph = Number(reading.ph.toFixed(2));
  reading.turbidity = Number(reading.turbidity.toFixed(2));
  reading.temperature = Number(reading.temperature.toFixed(1));
  return reading;
}

export function createSimulator({ db, config }) {
  let mode = 'normal';
  let timer = null;

  // A real device always wins: while it is sending data, the simulator stays quiet.
  function deviceIsActive() {
    const row = db.prepare("SELECT created_at FROM readings WHERE source = 'device' ORDER BY id DESC LIMIT 1").get();
    return !!row && (Date.now() - Date.parse(row.created_at)) / 1000 < config.deviceActiveSec;
  }

  function tick() {
    if (!config.simulatorEnabled || deviceIsActive()) return null;
    return ingestReading(db, nextReading(mode, getLatestReadingRow(db)), { source: 'simulator' });
  }

  // So the charts are not empty on first start: create 20 minutes of normal history.
  function backfill(minutes = 20) {
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM readings').get();
    if (total > 0) return;
    let previous = null;
    for (let i = minutes; i >= 1; i--) {
      previous = nextReading('normal', previous);
      ingestReading(db, previous, { source: 'simulator', at: new Date(Date.now() - i * 60_000) });
    }
  }

  return {
    get enabled() {
      return config.simulatorEnabled;
    },
    get mode() {
      return mode;
    },
    deviceIsActive,
    tick,
    setMode(newMode) {
      mode = newMode;
      return tick(); // show the effect immediately instead of waiting for the next timer tick
    },
    start() {
      if (!config.simulatorEnabled || timer) return;
      backfill();
      tick(); // a fresh reading right now, so the station doesn't look offline until the first timer tick
      timer = setInterval(tick, config.simulatorIntervalMs);
      timer.unref();
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
