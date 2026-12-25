// Run with:  npm test
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { loadConfig } from '../src/config.js';
import { createApp } from '../src/app.js';
import { signToken } from '../src/auth.js';
import { validateReading, checkDeviceStale } from '../src/readings.js';
import { evaluateReading } from '../src/alerts.js';
import { nextReading, SIMULATION_MODES } from '../src/simulator.js';

const SECRET = 'test-secret';
const DEVICE_KEY = 'test-device-key';
const USER = 'officer@test.org';
const PASS = 'correct-horse-battery';

// A throw-away site folder + a "secret" file next to it (to prove it can't be reached).
const scratch = mkdtempSync(path.join(tmpdir(), 'g9-test-'));
mkdirSync(path.join(scratch, 'site'));
writeFileSync(path.join(scratch, 'site', 'index.html'), '<h1>hello</h1>');
writeFileSync(path.join(scratch, 'secret.txt'), 'TOP SECRET');

async function startApp(overrides = {}) {
  const config = loadConfig({
    port: 0,
    dbPath: ':memory:',
    jwtSecret: SECRET,
    deviceApiKey: DEVICE_KEY,
    seedUsername: USER,
    seedPassword: PASS,
    simulatorEnabled: false,
    frontendDir: path.join(scratch, 'site'),
    ...overrides,
  });
  const app = createApp(config);
  const port = await app.start();
  const base = `http://127.0.0.1:${port}`;

  const call = async (method, url, { body, token, headers = {} } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null), res };
  };
  const login = async () => (await call('POST', '/api/auth/login', { body: { username: USER, password: PASS } })).body.token;
  const device = (reading) => call('POST', '/api/readings', { body: reading, headers: { 'x-api-key': DEVICE_KEY } });
  return { app, base, call, login, device };
}

const NORMAL = { ph: 7.2, turbidity: 3.1, temperature: 24.5, floating: true };

// =============================================================================
// Pure logic (no server needed)
// =============================================================================
test('validateReading accepts good data, converts text numbers, and lists every problem', () => {
  assert.deepEqual(validateReading({ ph: '7.256', turbidity: 3, temp: 24.46 }).reading, {
    ph: 7.26, turbidity: 3, temperature: 24.5, floating: true, online: true, pitch: null, roll: null, rssi: null,
  });
  const bad = validateReading({ ph: 15, turbidity: -1, temperature: 'hot', floating: 'maybe' });
  assert.equal(bad.errors.length, 4);
  assert.ok(validateReading(null).errors);
  assert.ok(validateReading([1, 2]).errors);
  assert.ok(validateReading({ ph: NaN, turbidity: 1, temperature: 1 }).errors);
});

test('evaluateReading triggers exactly the limits that are crossed', () => {
  const limits = { ph_min: 6.5, ph_max: 8.5, turbidity_max: 10, temp_max: 30 };
  const base = { ph: 7, turbidity: 3, temperature: 25, floating: true, online: true };
  const codes = (r) => evaluateReading({ ...base, ...r }, limits).map((a) => a.code);

  assert.deepEqual(codes({}), []);
  assert.deepEqual(codes({ ph: 6.4 }), ['ALT-PH-LOW']);
  assert.deepEqual(codes({ ph: 8.6 }), ['ALT-PH-HIGH']);
  assert.deepEqual(codes({ ph: 6.5 }), [], 'exactly on the limit is still OK');
  assert.deepEqual(codes({ turbidity: 10.01 }), ['ALT-TURB-HIGH']);
  assert.deepEqual(codes({ temperature: 30.1 }), ['ALT-TEMP-HIGH']);
  assert.deepEqual(codes({ floating: false }), ['ALT-FLOAT-TILT']);
  assert.deepEqual(codes({ online: false }), ['ALT-NET-OFFLINE']);
  assert.equal(codes({ ph: 5, turbidity: 20, temperature: 40, floating: false, online: false }).length, 5);
});

test('simulator modes produce the expected kind of data', () => {
  let r = null;
  for (let i = 0; i < 30; i++) r = nextReading('acidic_ph', r);
  assert.ok(r.ph < 6.5, 'acidic mode drives pH below the limit');
  for (let i = 0; i < 30; i++) r = nextReading('high_turbidity', r);
  assert.ok(r.turbidity > 10);
  for (let i = 0; i < 60; i++) r = nextReading('high_temp', r);
  assert.ok(r.temperature > 30);
  assert.equal(nextReading('tilt', null).floating, false);
  assert.equal(nextReading('network_drop', null).online, false);
  for (let i = 0; i < 200; i++) {
    r = nextReading('normal', r);
    assert.ok(r.ph >= 6.6 && r.ph <= 8.2 && r.turbidity <= 6.5 && r.temperature <= 27);
  }
  assert.ok(SIMULATION_MODES.includes('normal'));
});

// =============================================================================
// HTTP API
// =============================================================================
let ctx;
before(async () => (ctx = await startApp()));
after(async () => ctx.app.stop());

test('health endpoint is public', async () => {
  const { status, body } = await ctx.call('GET', '/api/health');
  assert.equal(status, 200);
  assert.equal(body.status, 'ok');
});

test('login: success, wrong password, unknown user, missing fields', async () => {
  const ok = await ctx.call('POST', '/api/auth/login', { body: { username: USER, password: PASS } });
  assert.equal(ok.status, 200);
  assert.ok(ok.body.token.split('.').length === 3);
  assert.equal(ok.body.user.role, 'admin');
  assert.equal(ok.body.user.passwordHash, undefined, 'never leak the hash');

  const upper = await ctx.call('POST', '/api/auth/login', { body: { username: USER.toUpperCase(), password: PASS } });
  assert.equal(upper.status, 200, 'username is case-insensitive');

  const wrongPass = await ctx.call('POST', '/api/auth/login', { body: { username: USER, password: 'nope' } });
  const wrongUser = await ctx.call('POST', '/api/auth/login', { body: { username: 'ghost@x.org', password: PASS } });
  assert.equal(wrongPass.status, 401);
  assert.equal(wrongUser.status, 401);
  assert.equal(wrongPass.body.error, wrongUser.body.error, 'same message for both - no username guessing');

  assert.equal((await ctx.call('POST', '/api/auth/login', { body: { username: USER } })).status, 400);
  assert.equal((await ctx.call('POST', '/api/auth/login', { body: { username: 5, password: {} } })).status, 400);
});

test('protected endpoints reject missing, garbage, tampered and expired tokens', async () => {
  for (const url of ['/api/state', '/api/readings', '/api/readings/latest', '/api/alerts', '/api/thresholds']) {
    assert.equal((await ctx.call('GET', url)).status, 401, url);
  }
  assert.equal((await ctx.call('GET', '/api/state', { token: 'garbage' })).status, 401);

  const good = await ctx.login();
  const [h, p, s] = good.split('.');
  const forged = Buffer.from(JSON.stringify({ sub: 1, username: 'x', role: 'admin', exp: 9999999999 })).toString('base64url');
  assert.equal((await ctx.call('GET', '/api/state', { token: `${h}.${forged}.${s}` })).status, 401, 'forged payload');

  const expired = signToken({ sub: 1, username: USER, role: 'admin' }, SECRET, -10);
  assert.equal((await ctx.call('GET', '/api/state', { token: expired })).status, 401, 'expired');

  const wrongSecret = signToken({ sub: 1, username: USER, role: 'admin' }, 'other-secret', 3600);
  assert.equal((await ctx.call('GET', '/api/state', { token: wrongSecret })).status, 401, 'signed with another secret');

  assert.equal((await ctx.call('GET', '/api/auth/me', { token: good })).body.user.username, USER);
});

test('device endpoint needs the API key and validates the payload', async () => {
  const noKey = await ctx.call('POST', '/api/readings', { body: NORMAL });
  assert.equal(noKey.status, 401);
  const wrongKey = await ctx.call('POST', '/api/readings', { body: NORMAL, headers: { 'x-api-key': 'wrong' } });
  assert.equal(wrongKey.status, 401);

  const invalid = await ctx.device({ ph: 20, turbidity: 'x', temperature: 25 });
  assert.equal(invalid.status, 400);
  assert.match(invalid.body.error, /ph must be/);
  assert.match(invalid.body.error, /turbidity must be/);

  const notJson = await fetch(ctx.base + '/api/readings', { method: 'POST', headers: { 'x-api-key': DEVICE_KEY, 'Content-Type': 'application/json' }, body: '{oops' });
  assert.equal(notJson.status, 400);

  const huge = await fetch(ctx.base + '/api/readings', { method: 'POST', headers: { 'x-api-key': DEVICE_KEY }, body: 'x'.repeat(200_000) });
  assert.equal(huge.status, 413);

  const ok = await ctx.device(NORMAL);
  assert.equal(ok.status, 201);
  assert.deepEqual(ok.body.alerts, []);
  assert.ok(ok.body.id > 0);
});

test('a bad reading opens an alert, it stays single while ongoing, and resolves on recovery', async () => {
  const token = await ctx.login();
  const active = async () => (await ctx.call('GET', '/api/alerts?status=active', { token })).body.alerts;

  assert.equal((await active()).length, 0);

  const first = await ctx.device({ ...NORMAL, ph: 5.9 });
  assert.deepEqual(first.body.alerts, ['ALT-PH-LOW']);
  await ctx.device({ ...NORMAL, ph: 5.7 });
  await ctx.device({ ...NORMAL, ph: 5.5 });

  let alerts = await active();
  assert.equal(alerts.length, 1, 'no duplicate alert rows while the problem continues');
  assert.equal(alerts[0].code, 'ALT-PH-LOW');
  assert.equal(alerts[0].severity, 'High Warning');
  assert.match(alerts[0].condition, /pH 5\.50 is below limit \(6\.5\)/, 'message shows the latest value');
  assert.equal(alerts[0].acknowledged, false);

  await ctx.device(NORMAL);
  assert.equal((await active()).length, 0, 'alert resolved after recovery');
  const resolved = (await ctx.call('GET', '/api/alerts?status=resolved', { token })).body.alerts;
  assert.equal(resolved.length, 1);
  assert.ok(resolved[0].resolvedAt);
});

test('turbidity, temperature and floating-switch alerts all work together', async () => {
  const token = await ctx.login();
  const res = await ctx.device({ ph: 7, turbidity: 14.5, temperature: 33.2, floating: false, pitch: 38 });
  assert.deepEqual(res.body.alerts.sort(), ['ALT-FLOAT-TILT', 'ALT-TEMP-HIGH', 'ALT-TURB-HIGH']);

  const { body } = await ctx.call('GET', '/api/state', { token });
  const bySeverity = Object.fromEntries(body.activeAlerts.map((a) => [a.code, a.severity]));
  assert.equal(bySeverity['ALT-TURB-HIGH'], 'Critical Alarm');
  assert.equal(bySeverity['ALT-TEMP-HIGH'], 'High Warning');
  assert.equal(body.sensor.floating.isTilted, true);
  assert.match(body.activeAlerts.find((a) => a.code === 'ALT-FLOAT-TILT').condition, /38° Pitch/);
  assert.equal(body.historicalLogs[0].alertTriggered, 'High Turbidity Warning', 'summary uses the highest-priority alert');

  await ctx.device(NORMAL);
  assert.equal((await ctx.call('GET', '/api/state', { token })).body.activeAlerts.length, 0);
});

test('acknowledging an alert', async () => {
  const token = await ctx.login();
  await ctx.device({ ...NORMAL, turbidity: 15 });
  const [alert] = (await ctx.call('GET', '/api/alerts?status=active', { token })).body.alerts;

  assert.equal((await ctx.call('POST', `/api/alerts/${alert.id}/acknowledge`)).status, 401, 'needs login');
  const ack = await ctx.call('POST', `/api/alerts/${alert.id}/acknowledge`, { token });
  assert.equal(ack.status, 200);
  assert.equal(ack.body.acknowledged, true);
  assert.equal(ack.body.acknowledgedBy, USER);
  assert.equal(ack.body.status, 'active', 'acknowledged is not the same as resolved');

  const again = await ctx.call('POST', `/api/alerts/${alert.id}/acknowledge`, { token });
  assert.equal(again.body.acknowledgedAt, ack.body.acknowledgedAt, 'idempotent');

  assert.equal((await ctx.call('POST', '/api/alerts/99999/acknowledge', { token })).status, 404);
  assert.equal((await ctx.call('POST', '/api/alerts/abc/acknowledge', { token })).status, 400);
  assert.equal((await ctx.call('GET', '/api/alerts?status=bogus', { token })).status, 400);
  await ctx.device(NORMAL);
});

test('state snapshot has the shape the pages expect, newest log first', async () => {
  const token = await ctx.login();
  await ctx.device({ ph: 7.11, turbidity: 2.22, temperature: 21.3 });
  await ctx.device({ ph: 7.77, turbidity: 4.44, temperature: 22.6 });

  const { body } = await ctx.call('GET', '/api/state', { token });
  assert.equal(body.hasData, true);
  assert.equal(body.sensor.ph, 7.77);
  assert.equal(body.sensor.turbidity, 4.44);
  assert.equal(body.sensor.temperature, 22.6);
  assert.equal(body.sensor.source, 'device');
  assert.equal(body.connection.online, true);
  assert.equal(body.historicalLogs[0].ph, 7.77);
  assert.equal(body.historicalLogs[1].ph, 7.11);
  assert.ok(body.historicalLogs.length <= 50);
  assert.deepEqual(Object.keys(body.historicalLogs[0]).sort(), ['alertTriggered', 'floating', 'network', 'ph', 'temp', 'timestamp', 'turbidity']);
  assert.deepEqual(body.activeAlerts, []);
  assert.equal(body.simulation.enabled, false);

  const latest = await ctx.call('GET', '/api/readings/latest', { token });
  assert.equal(latest.body.ph, 7.77);
  assert.equal(latest.body.floating, true);
});

test('readings list: limit, ordering, bad dates', async () => {
  const token = await ctx.login();
  for (let i = 0; i < 5; i++) await ctx.device({ ...NORMAL, ph: 7 + i / 10 });
  const list = await ctx.call('GET', '/api/readings?limit=3', { token });
  assert.equal(list.body.count, 3);
  assert.ok(list.body.readings[0].id > list.body.readings[1].id);
  assert.equal((await ctx.call('GET', '/api/readings?from=not-a-date', { token })).status, 400);

  const future = new Date(Date.now() + 3_600_000).toISOString();
  assert.equal((await ctx.call('GET', `/api/readings?from=${encodeURIComponent(future)}`, { token })).body.count, 0);
  assert.equal((await ctx.call('GET', '/api/readings?limit=99999', { token })).status, 200, 'oversized limit is clamped, not an error');
});

test('thresholds can be read and changed (admin), and changes affect new alerts', async () => {
  const token = await ctx.login();
  assert.deepEqual((await ctx.call('GET', '/api/thresholds', { token })).body, { ph_min: 6.5, ph_max: 8.5, turbidity_max: 10, temp_max: 30 });

  assert.equal((await ctx.call('PUT', '/api/thresholds', { token, body: { ph_min: 9, ph_max: 8 } })).status, 400);
  assert.equal((await ctx.call('PUT', '/api/thresholds', { token, body: { temp_max: 'hot' } })).status, 400);
  assert.equal((await ctx.call('PUT', '/api/thresholds', { token, body: { turbidity_max: -3 } })).status, 400);
  assert.equal((await ctx.call('PUT', '/api/thresholds', { body: { temp_max: 20 } })).status, 401);

  const updated = await ctx.call('PUT', '/api/thresholds', { token, body: { temp_max: 20 } });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.temp_max, 20);
  assert.deepEqual((await ctx.device({ ...NORMAL, temperature: 25 })).body.alerts, ['ALT-TEMP-HIGH']);

  await ctx.call('PUT', '/api/thresholds', { token, body: { temp_max: 30 } });
  await ctx.device(NORMAL);
});

test('non-admin users cannot change thresholds', async () => {
  const { createUser } = await import('../src/db.js');
  createUser(ctx.app.db, 'viewer@test.org', 'viewer-password-1', 'officer');
  const login = await ctx.call('POST', '/api/auth/login', { body: { username: 'viewer@test.org', password: 'viewer-password-1' } });
  assert.equal(login.body.user.role, 'officer');
  assert.equal((await ctx.call('PUT', '/api/thresholds', { token: login.body.token, body: { temp_max: 50 } })).status, 403);
});

test('device going silent raises an offline alert once, and recovers when data returns', async () => {
  const token = await ctx.login();
  await ctx.device(NORMAL);

  const later = new Date(Date.now() + 120_000);
  assert.equal(checkDeviceStale(ctx.app.db, 30, later), true);
  assert.equal(checkDeviceStale(ctx.app.db, 30, later), false, 'only one offline alert');
  let alerts = (await ctx.call('GET', '/api/alerts?status=active', { token })).body.alerts;
  assert.deepEqual(alerts.map((a) => a.code), ['ALT-NET-OFFLINE']);
  assert.match(alerts[0].condition, /No data received/);

  await ctx.device(NORMAL);
  alerts = (await ctx.call('GET', '/api/alerts?status=active', { token })).body.alerts;
  assert.equal(alerts.length, 0, 'resolved when the device is back');
});

test('simulation endpoint is refused when the simulator is off', async () => {
  const token = await ctx.login();
  assert.equal((await ctx.call('POST', '/api/simulation', { token, body: { mode: 'tilt' } })).status, 409);
});

test('static files are served, and path traversal cannot escape the site folder', async () => {
  const index = await fetch(ctx.base + '/');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-type'), /text\/html/);
  assert.equal(await index.text(), '<h1>hello</h1>');
  assert.equal((await fetch(ctx.base + '/missing.html')).status, 404);

  const raw = (p) =>
    new Promise((resolve, reject) => {
      const req = http.request({ host: '127.0.0.1', port: new URL(ctx.base).port, path: p, method: 'GET' }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, data }));
      });
      req.on('error', reject);
      req.end();
    });
  for (const attack of ['/../secret.txt', '/..%2fsecret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/%00', '/%zz']) {
    const r = await raw(attack);
    assert.ok([400, 403, 404].includes(r.status), `${attack} -> ${r.status}`);
    assert.ok(!r.data.includes('TOP SECRET'), `${attack} leaked the secret file`);
  }
});

test('unknown API routes and wrong methods give clean errors', async () => {
  assert.equal((await ctx.call('GET', '/api/nope')).status, 404);
  assert.equal((await ctx.call('DELETE', '/api/health')).status, 405);
  const post = await ctx.call('POST', '/index.html');
  assert.equal(post.status, 405);
});

// =============================================================================
// Separate app instances for special situations
// =============================================================================
test('login is rate limited after repeated failures', async () => {
  const local = await startApp();
  try {
    for (let i = 0; i < 10; i++) {
      assert.equal((await local.call('POST', '/api/auth/login', { body: { username: USER, password: 'wrong' + i } })).status, 401);
    }
    assert.equal((await local.call('POST', '/api/auth/login', { body: { username: USER, password: 'wrong' } })).status, 429);
    assert.equal((await local.call('POST', '/api/auth/login', { body: { username: USER, password: PASS } })).status, 429, 'even the right password waits');
  } finally {
    await local.app.stop();
  }
});

test('demo simulator: seeds history, drives alerts through the buttons, and yields to a real device', async () => {
  const local = await startApp({ simulatorEnabled: true, simulatorIntervalMs: 60_000 });
  try {
    const token = await local.login();
    let { body } = await local.call('GET', '/api/state', { token });
    assert.ok(body.historicalLogs.length >= 20, 'history backfilled so charts are not empty');
    assert.equal(body.connection.online, true, 'looks online straight after start');
    assert.equal(body.sensor.source, 'simulator');
    assert.equal(body.simulation.enabled, true);

    assert.equal((await local.call('POST', '/api/simulation', { token, body: { mode: 'explode' } })).status, 400);

    for (let i = 0; i < 10; i++) await local.call('POST', '/api/simulation', { token, body: { mode: 'acidic_ph' } });
    ({ body } = await local.call('GET', '/api/state', { token }));
    assert.equal(body.simulationMode, 'acidic_ph');
    assert.ok(body.sensor.ph < 6.5);
    assert.ok(body.activeAlerts.some((a) => a.code === 'ALT-PH-LOW'));

    await local.call('POST', '/api/simulation', { token, body: { mode: 'network_drop' } });
    ({ body } = await local.call('GET', '/api/state', { token }));
    assert.equal(body.connection.online, false);
    assert.ok(body.activeAlerts.some((a) => a.code === 'ALT-NET-OFFLINE'));

    for (let i = 0; i < 3; i++) await local.call('POST', '/api/simulation', { token, body: { mode: 'normal' } });
    ({ body } = await local.call('GET', '/api/state', { token }));
    assert.equal(body.activeAlerts.length, 0, 'back to normal clears the alerts');

    // A real device appears -> simulation pauses and the device's numbers are what we see.
    await local.device({ ph: 7.01, turbidity: 1.1, temperature: 19.9 });
    const before = (await local.call('GET', '/api/readings?limit=500', { token })).body.count;
    const sim = await local.call('POST', '/api/simulation', { token, body: { mode: 'tilt' } });
    assert.equal(sim.body.deviceActive, true);
    assert.ok(sim.body.note);
    const after = (await local.call('GET', '/api/readings?limit=500', { token })).body.count;
    assert.equal(after, before, 'no fake reading is added while a real device is active');
    ({ body } = await local.call('GET', '/api/state', { token }));
    assert.equal(body.sensor.source, 'device');
    assert.equal(body.sensor.ph, 7.01);
  } finally {
    await local.app.stop();
  }
});

test('passwords are stored hashed, never in plain text', async () => {
  const local = await startApp();
  try {
    const row = local.app.db.prepare('SELECT password_hash FROM users WHERE username = ?').get(USER);
    assert.ok(row.password_hash.startsWith('scrypt$'));
    assert.ok(!row.password_hash.includes(PASS));
  } finally {
    await local.app.stop();
  }
});
