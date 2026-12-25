// Stops password-guessing: after too many failed logins from one address, make it wait.
export function createLoginLimiter({ maxFailures = 10, windowMs = 60_000 } = {}) {
  const failures = new Map(); // ip -> { count, resetAt }

  const current = (ip) => {
    const entry = failures.get(ip);
    if (!entry || entry.resetAt <= Date.now()) {
      failures.delete(ip);
      return null;
    }
    return entry;
  };

  return {
    isBlocked: (ip) => (current(ip)?.count ?? 0) >= maxFailures,
    recordFailure(ip) {
      const entry = current(ip) ?? { count: 0, resetAt: Date.now() + windowMs };
      entry.count += 1;
      failures.set(ip, entry);
    },
    reset: (ip) => failures.delete(ip),
  };
}
