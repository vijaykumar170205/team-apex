import { HttpError } from '../http.js';
import { verifyPassword, signToken } from '../auth.js';
import { requireUser } from '../middleware.js';

// A hash to compare against when the username does not exist, so "wrong user" and
// "wrong password" take the same time and give the same answer (no username guessing).
const DUMMY_HASH = 'scrypt$00000000000000000000000000000000$' + '00'.repeat(64);

export function authRoutes(router, { db, config, limiter }) {
  // POST /api/auth/login   body: { "username": "...", "password": "..." }
  router.post('/api/auth/login', (ctx) => {
    const ip = ctx.req.socket.remoteAddress || 'unknown';
    if (limiter.isBlocked(ip)) throw new HttpError(429, 'Too many failed attempts. Please wait a minute and try again.');

    const { username, password } = ctx.body;
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      throw new HttpError(400, 'username and password are required');
    }

    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim());
    const passwordOk = verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
    if (!user || !passwordOk) {
      limiter.recordFailure(ip);
      throw new HttpError(401, 'Invalid username or password');
    }

    limiter.reset(ip);
    const token = signToken({ sub: user.id, username: user.username, role: user.role }, config.jwtSecret, config.tokenTtlSec);
    ctx.send(200, {
      token,
      expiresInSeconds: config.tokenTtlSec,
      user: { id: user.id, username: user.username, role: user.role },
    });
  });

  // GET /api/auth/me  - who am I? (also a cheap way for the front end to check a token is still valid)
  router.get('/api/auth/me', requireUser(config), (ctx) => ctx.send(200, { user: ctx.user }));
}
