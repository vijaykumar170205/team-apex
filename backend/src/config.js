// Reads settings from environment variables (and an optional .env file).
// Keeping all settings in one place makes the rest of the code easy to follow.
import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function loadConfig(overrides = {}) {
  const envFile = path.join(backendRoot, '.env');
  if (existsSync(envFile) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envFile); // built into Node 22 - no "dotenv" package needed
  }
  const env = process.env;

  const toBool = (value, fallback) =>
    value === undefined || value === '' ? fallback : ['1', 'true', 'on', 'yes'].includes(String(value).toLowerCase());
  const toNum = (value, fallback) => {
    const n = Number(value);
    return value !== undefined && value !== '' && Number.isFinite(n) ? n : fallback;
  };

  return {
    port: toNum(env.PORT, 4000),
    dbPath: env.DB_PATH || path.join(backendRoot, 'data', 'water.db'),

    jwtSecret: env.JWT_SECRET || randomBytes(32).toString('hex'),
    jwtSecretIsRandom: !env.JWT_SECRET,
    tokenTtlSec: toNum(env.TOKEN_TTL_HOURS, 8) * 3600,

    deviceApiKey: env.DEVICE_API_KEY || 'g9-device-key',
    deviceKeyIsDefault: !env.DEVICE_API_KEY,

    seedUsername: env.SEED_USERNAME || 'surveillance.officer@group9.org',
    seedPassword: env.SEED_PASSWORD || 'aquaPass2026',

    simulatorEnabled: toBool(env.SIMULATOR, true),
    simulatorIntervalMs: toNum(env.SIMULATOR_INTERVAL_MS, 3000),
    deviceActiveSec: 15, // if a real device sent data this recently, the simulator pauses
    offlineAfterSec: toNum(env.OFFLINE_AFTER_SEC, 30),
    retentionDays: toNum(env.RETENTION_DAYS, 30),

    frontendDir: env.FRONTEND_DIR ? path.resolve(env.FRONTEND_DIR) : path.resolve(backendRoot, '..', 'frontend', 'dist'),
    corsOrigin: env.CORS_ORIGIN || '',

    ...overrides,
  };
}
