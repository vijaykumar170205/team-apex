// "Guards" that routes can put in front of a handler.
import { timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';
import { verifyToken } from './auth.js';

// Browser users: must send "Authorization: Bearer <token>" obtained from /api/auth/login.
export function requireUser(config) {
  return (ctx) => {
    const header = ctx.req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const payload = token ? verifyToken(token, config.jwtSecret) : null;
    if (!payload) throw new HttpError(401, 'Login required (missing, invalid or expired token)');
    ctx.user = { id: payload.sub, username: payload.username, role: payload.role };
  };
}

export function requireAdmin(ctx) {
  if (ctx.user?.role !== 'admin') throw new HttpError(403, 'Administrator access required');
}

// Hardware: must send the shared secret in the "x-api-key" header.
export function requireDeviceKey(config) {
  const expected = Buffer.from(config.deviceApiKey);
  return (ctx) => {
    const given = Buffer.from(String(ctx.req.headers['x-api-key'] || ''));
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new HttpError(401, 'Invalid or missing device API key (send it in the x-api-key header)');
    }
  };
}
