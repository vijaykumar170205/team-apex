// npm run create-user -- someone@example.com StrongPassword123 [admin|officer]
import { loadConfig } from '../src/config.js';
import { openDatabase, createUser } from '../src/db.js';

const [username, password, role = 'officer'] = process.argv.slice(2);
if (!username || !password) {
  console.error('Usage: npm run create-user -- <username> <password> [admin|officer]');
  process.exit(1);
}
if (password.length < 8) {
  console.error('Password must be at least 8 characters.');
  process.exit(1);
}
if (!['admin', 'officer'].includes(role)) {
  console.error('Role must be "admin" or "officer".');
  process.exit(1);
}

const db = openDatabase(loadConfig());
try {
  createUser(db, username, password, role);
  console.log(`Created ${role} "${username}".`);
} catch (err) {
  console.error(/UNIQUE/.test(err.message) ? `User "${username}" already exists.` : err.message);
  process.exit(1);
}
