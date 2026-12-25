import { HttpError } from '../http.js';
import { requireUser, requireDeviceKey } from '../middleware.js';
import { validateReading, ingestReading, getLatestReadingRow, listReadingRows, serializeReading } from '../readings.js';

export function readingRoutes(router, { db, config }) {
  // POST /api/readings   (called by the ESP8266 / device)
  //   header: x-api-key: <DEVICE_API_KEY>
  //   body:   { "ph": 7.25, "turbidity": 12.4, "temperature": 26.8, "floating": true }
  router.post('/api/readings', requireDeviceKey(config), (ctx) => {
    const { reading, errors } = validateReading(ctx.body);
    if (errors) throw new HttpError(400, errors.join('; '));

    const result = ingestReading(db, reading, { source: 'device' });
    ctx.send(201, { id: result.id, receivedAt: result.createdAt, alerts: result.alerts });
  });

  // GET /api/readings?limit=50&from=2026-01-01T00:00:00Z&to=...
  router.get('/api/readings', requireUser(config), (ctx) => {
    const limit = Math.min(Math.max(parseInt(ctx.query.limit ?? '50', 10) || 50, 1), 500);
    const from = ctx.query.from ? new Date(ctx.query.from) : null;
    const to = ctx.query.to ? new Date(ctx.query.to) : null;
    if ((from && isNaN(from)) || (to && isNaN(to))) throw new HttpError(400, 'from/to must be valid dates');

    const rows = listReadingRows(db, { limit, from: from?.toISOString(), to: to?.toISOString() });
    ctx.send(200, { count: rows.length, readings: rows.map(serializeReading) });
  });

  // GET /api/readings/latest
  router.get('/api/readings/latest', requireUser(config), (ctx) => {
    const row = getLatestReadingRow(db);
    if (!row) throw new HttpError(404, 'No readings yet');
    ctx.send(200, serializeReading(row));
  });
}
