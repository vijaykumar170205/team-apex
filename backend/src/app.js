// Builds the whole application. Kept separate from server.js so the tests can start a private copy.
import { createServer } from 'node:http';
import { existsSync } from 'node:fs';
import { openDatabase } from './db.js';
import { createRouter, sendError, HttpError } from './http.js';
import { createStaticHandler } from './static.js';
import { createSimulator } from './simulator.js';
import { createLoginLimiter } from './rateLimit.js';
import { pruneOldReadings, checkDeviceStale } from './readings.js';
import { authRoutes } from './routes/auth.js';
import { readingRoutes } from './routes/readings.js';
import { alertRoutes } from './routes/alerts.js';
import { stateRoutes } from './routes/state.js';

export function createApp(config) {
  const db = openDatabase(config);
  const simulator = createSimulator({ db, config });
  const limiter = createLoginLimiter();
  const context = { db, config, simulator, limiter };

  const router = createRouter();
  authRoutes(router, context);
  readingRoutes(router, context);
  alertRoutes(router, context);
  stateRoutes(router, context);

  const serveStatic = createStaticHandler(config.frontendDir);

  const server = createServer(async (req, res) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      if (config.corsOrigin) {
        res.setHeader('Access-Control-Allow-Origin', config.corsOrigin);
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-api-key');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
      }

      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        const handled = await router.handle(req, res, url);
        if (!handled) throw new HttpError(404, 'Unknown API endpoint');
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
      await serveStatic(req, res, url.pathname);
    } catch (err) {
      if (res.headersSent) return res.end();
      sendError(res, err);
    }
  });

  const timers = [];

  return {
    server,
    db,
    simulator,
    async start() {
      simulator.start();
      // Every few seconds: has the device gone quiet? Every hour: delete very old data.
      timers.push(setInterval(() => checkDeviceStale(db, config.offlineAfterSec), 5000));
      timers.push(setInterval(() => pruneOldReadings(db, config.retentionDays), 3_600_000));
      pruneOldReadings(db, config.retentionDays);
      timers.forEach((t) => t.unref());

      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(config.port, resolve);
      });
      return server.address().port;
    },
    async stop() {
      simulator.stop();
      timers.forEach(clearInterval);
      await new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
      db.close();
    },
    frontendBuilt: () => existsSync(config.frontendDir),
  };
}
