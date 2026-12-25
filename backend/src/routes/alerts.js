import { HttpError } from '../http.js';
import { requireUser, requireAdmin } from '../middleware.js';
import { serializeAlert } from '../alerts.js';
import { getThresholds } from '../db.js';

export function alertRoutes(router, { db, config }) {
  // GET /api/alerts?status=active|resolved|all&limit=100
  router.get('/api/alerts', requireUser(config), (ctx) => {
    const status = ctx.query.status ?? 'all';
    if (!['active', 'resolved', 'all'].includes(status)) throw new HttpError(400, 'status must be active, resolved or all');
    const limit = Math.min(Math.max(parseInt(ctx.query.limit ?? '100', 10) || 100, 1), 500);

    const rows =
      status === 'all'
        ? db.prepare('SELECT * FROM alerts ORDER BY id DESC LIMIT ?').all(limit)
        : db.prepare('SELECT * FROM alerts WHERE status = ? ORDER BY id DESC LIMIT ?').all(status, limit);
    ctx.send(200, { count: rows.length, alerts: rows.map(serializeAlert) });
  });

  // POST /api/alerts/12/acknowledge   - "I have seen this alert"
  router.post('/api/alerts/:id/acknowledge', requireUser(config), (ctx) => {
    const id = Number(ctx.params.id);
    if (!Number.isInteger(id)) throw new HttpError(400, 'Alert id must be a number');

    const alert = db.prepare('SELECT * FROM alerts WHERE id = ?').get(id);
    if (!alert) throw new HttpError(404, 'Alert not found');

    if (!alert.acknowledged) {
      db.prepare('UPDATE alerts SET acknowledged = 1, acknowledged_by = ?, acknowledged_at = ? WHERE id = ?').run(
        ctx.user.username,
        new Date().toISOString(),
        id,
      );
    }
    ctx.send(200, serializeAlert(db.prepare('SELECT * FROM alerts WHERE id = ?').get(id)));
  });

  // GET /api/thresholds  - the limits that trigger alerts
  router.get('/api/thresholds', requireUser(config), (ctx) => ctx.send(200, getThresholds(db)));

  // PUT /api/thresholds  (admin only)  body: any of { ph_min, ph_max, turbidity_max, temp_max }
  router.put('/api/thresholds', requireUser(config), requireAdmin, (ctx) => {
    const current = getThresholds(db);
    const next = { ...current };
    for (const key of Object.keys(current)) {
      if (ctx.body[key] === undefined) continue;
      const value = Number(ctx.body[key]);
      if (!Number.isFinite(value)) throw new HttpError(400, `${key} must be a number`);
      next[key] = value;
    }
    if (next.ph_min < 0 || next.ph_max > 14 || next.ph_min >= next.ph_max) {
      throw new HttpError(400, 'ph_min must be lower than ph_max and both must be between 0 and 14');
    }
    if (next.turbidity_max <= 0 || next.temp_max <= 0) throw new HttpError(400, 'turbidity_max and temp_max must be above 0');

    const save = db.prepare('INSERT INTO thresholds (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const [key, value] of Object.entries(next)) save.run(key, value);
    ctx.send(200, next);
  });
}
