import { HttpError } from '../http.js';
import { requireUser } from '../middleware.js';
import { buildState } from '../state.js';
import { SIMULATION_MODES } from '../simulator.js';

export function stateRoutes(router, { db, config, simulator }) {
  // GET /api/health  - public, handy for checking the server is up
  router.get('/api/health', (ctx) => {
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM readings').get();
    ctx.send(200, { status: 'ok', time: new Date().toISOString(), readings: total });
  });

  // GET /api/state  - everything the Dashboard / Sensors / Alerts pages need, in one request
  router.get('/api/state', requireUser(config), (ctx) => ctx.send(200, buildState(db, config, simulator)));

  // POST /api/simulation   body: { "mode": "acidic_ph" }   - powers the demo buttons on the Dashboard
  router.post('/api/simulation', requireUser(config), (ctx) => {
    if (!simulator.enabled) throw new HttpError(409, 'The simulator is turned off (SIMULATOR=off in the server settings)');
    const { mode } = ctx.body;
    if (!SIMULATION_MODES.includes(mode)) throw new HttpError(400, `mode must be one of: ${SIMULATION_MODES.join(', ')}`);

    const deviceActive = simulator.deviceIsActive();
    simulator.setMode(mode);
    ctx.send(200, {
      mode,
      deviceActive,
      note: deviceActive ? 'A real device is currently sending data, so simulated readings are paused.' : undefined,
    });
  });
}
