// A very small router + helpers, so the project needs no web framework.
// (If your course uses Express, the route handlers in /routes translate almost 1:1.)

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export function sendError(res, err) {
  if (err instanceof HttpError) {
    // After an oversized upload the rest of the body is still arriving: close this connection afterwards.
    if (err.status === 413) res.setHeader('Connection', 'close');
    return sendJson(res, err.status, { error: err.message });
  }
  console.error('Unexpected error:', err);
  return sendJson(res, 500, { error: 'Internal server error' });
}

function readJsonBody(req, limitBytes = 100_000) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    req.on('data', (chunk) => {
      if (tooLarge) return; // keep draining (and discarding) so the connection stays healthy
      size += chunk.length;
      if (size > limitBytes) {
        tooLarge = true;
        chunks.length = 0;
        reject(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      if (size === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Request body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

export function createRouter() {
  const routes = [];

  // add('GET', '/api/alerts/:id', middleware1, middleware2, handler)
  function add(method, pattern, ...handlers) {
    const keys = [];
    const regex = new RegExp(
      '^' +
        pattern.replace(/:([a-zA-Z]+)/g, (_, key) => {
          keys.push(key);
          return '([^/]+)';
        }) +
        '/?$',
    );
    routes.push({ method, regex, keys, handlers });
  }

  // Returns false when no route matches, so the caller can try something else.
  async function handle(req, res, url) {
    let pathMatched = false;
    for (const route of routes) {
      const match = route.regex.exec(url.pathname);
      if (!match) continue;
      pathMatched = true;
      if (route.method !== req.method) continue;

      const params = {};
      route.keys.forEach((key, i) => (params[key] = decodeURIComponent(match[i + 1])));

      const ctx = {
        req,
        res,
        params,
        query: Object.fromEntries(url.searchParams),
        body: ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readJsonBody(req) : {},
        user: null,
        send: (status, data) => sendJson(res, status, data),
      };
      for (const handler of route.handlers) {
        await handler(ctx);
        if (res.writableEnded) break;
      }
      return true;
    }
    if (pathMatched) throw new HttpError(405, 'Method not allowed');
    return false;
  }

  return {
    handle,
    get: (p, ...h) => add('GET', p, ...h),
    post: (p, ...h) => add('POST', p, ...h),
    put: (p, ...h) => add('PUT', p, ...h),
  };
}
