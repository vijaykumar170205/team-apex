// Builds the single "everything the pages need" snapshot returned by GET /api/state.
// The shape deliberately mirrors the object the old front-end simulator kept in localStorage,
// so the pages needed very few changes.
import { getLatestReadingRow, listReadingRows, serializeReading } from './readings.js';
import { serializeAlert } from './alerts.js';

export function buildState(db, config, simulator) {
  const latest = getLatestReadingRow(db);
  const ageSec = latest ? (Date.now() - Date.parse(latest.created_at)) / 1000 : Infinity;
  const online = !!latest && !!latest.online && ageSec <= config.offlineAfterSec;

  const activeAlerts = db
    .prepare("SELECT * FROM alerts WHERE status = 'active' ORDER BY id DESC")
    .all()
    .map(serializeAlert);

  const logs = listReadingRows(db, { limit: 50 }).map((row) => ({
    timestamp: row.created_at,
    ph: row.ph,
    turbidity: row.turbidity,
    temp: row.temperature,
    floating: row.floating ? 'Upright & Floating' : 'WARNING: Buoy Capsize / Tilt',
    network: row.online ? 'Online' : 'OFFLINE / Packet Drop',
    alertTriggered: row.alert_summary,
  }));

  return {
    hasData: !!latest,
    connection: {
      online,
      carrier: 'WaterNet Cellular IoT',
      type: 'SIM 4G LTE',
      rssi: latest?.rssi ?? -68,
      lastSeenSecondsAgo: latest ? Math.round(ageSec) : null,
    },
    sensor: {
      ph: latest?.ph ?? 0,
      turbidity: latest?.turbidity ?? 0,
      temperature: latest?.temperature ?? 0,
      floating: {
        status: !latest || latest.floating ? 'Upright & Floating' : 'WARNING: Buoy Capsize / Tilt',
        isTilted: !!latest && !latest.floating,
        pitch: latest?.pitch ?? 0,
        roll: latest?.roll ?? 0,
      },
      lastUpdated: latest?.created_at ?? null,
      source: latest?.source ?? null,
    },
    simulation: { enabled: simulator.enabled, mode: simulator.mode, deviceActive: simulator.deviceIsActive() },
    simulationMode: simulator.mode,
    activeAlerts,
    historicalLogs: logs,
  };
}
