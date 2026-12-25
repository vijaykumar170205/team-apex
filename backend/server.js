`1// Entry point:  npm start
import { loadConfig } from './src/config.js';
import { createApp } from './src/app.js';

const config = loadConfig();
const app = createApp(config);

try {
  const port = await app.start();
  console.log('');
  console.log('  Floating Water Quality Monitor - backend');
  console.log(`  Server:      http://localhost:${port}`);
  console.log(`  Health:      http://localhost:${port}/api/health`);
  console.log(`  Front end:   ${app.frontendBuilt() ? config.frontendDir : 'NOT BUILT yet - run "npm run build" in /frontend (or use "npm run dev" there)'}`);
  console.log(`  Simulator:   ${config.simulatorEnabled ? 'ON  (demo readings every ' + config.simulatorIntervalMs / 1000 + 's, pauses when a real device sends data)' : 'OFF (only real device readings)'}`);
  console.log(`  Login:       ${config.seedUsername}  (seeded on first run)`);
  if (config.jwtSecretIsRandom) console.log('  WARNING:     JWT_SECRET not set - using a random one (logins reset on restart). See .env.example');
  if (config.deviceKeyIsDefault) console.log(`  WARNING:     using the default device key "${config.deviceApiKey}". Set DEVICE_API_KEY in .env`);
  console.log('');
} catch (err) {
  if (err.code === 'EADDRINUSE') console.error(`Port ${config.port} is already in use. Change PORT in .env or stop the other program.`);
  else console.error('Could not start the server:', err);
  process.exit(1);
}

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await app.stop();
    process.exit(0);
  });
}
