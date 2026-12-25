// Pretends to be the ESP8266 on the buoy: sends a reading to the server every few seconds
// using exactly the same HTTP request your real hardware would send.
//
//   npm run device                          (normal water, every 3 s)
//   npm run device -- --mode acidic_ph      (pH keeps dropping -> alert!)
//   npm run device -- --mode tilt --every 5
//   modes: normal | acidic_ph | high_turbidity | high_temp | tilt | network_drop
import { nextReading, SIMULATION_MODES } from '../src/simulator.js';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, arg, i, all) => (arg.startsWith('--') ? [...pairs, [arg.slice(2), all[i + 1]]] : pairs), []),
);
const url = (args.url || 'http://localhost:4000').replace(/\/$/, '');
const key = args.key || process.env.DEVICE_API_KEY || 'g9-device-key';
const everySec = Number(args.every || 3);
const mode = args.mode || 'normal';

if (!SIMULATION_MODES.includes(mode)) {
  console.error(`Unknown mode "${mode}". Choose one of: ${SIMULATION_MODES.join(', ')}`);
  process.exit(1);
}

let previous = null;
async function send() {
  const reading = nextReading(mode, previous);
  previous = reading;
  // The real device only knows what its sensors tell it - it has no "online" flag.
  const payload = {
    ph: reading.ph,
    turbidity: reading.turbidity,
    temperature: reading.temperature,
    floating: reading.floating,
    rssi: reading.rssi,
  };
  try {
    const res = await fetch(`${url}/api/readings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(payload),
    });
    const body = await res.json();
    const alerts = body.alerts?.length ? `  ALERTS: ${body.alerts.join(', ')}` : '';
    console.log(`${new Date().toLocaleTimeString()}  ${res.status}  ph=${payload.ph} turb=${payload.turbidity} temp=${payload.temperature}${alerts}${res.ok ? '' : '  ' + body.error}`);
  } catch (err) {
    console.log(`${new Date().toLocaleTimeString()}  could not reach ${url} (${err.cause?.code || err.message})`);
  }
}

console.log(`Device simulator -> ${url}  mode=${mode}  every ${everySec}s   (Ctrl+C to stop)`);
send();
setInterval(send, everySec * 1000);
