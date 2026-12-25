# Floating Water Quality Monitor — Full-Stack Project (Group 9)

Floating sensor buoy (pH · turbidity · temperature · float switch) → **backend API + database** → **web dashboard with alerts**.

```
 Buoy (Arduino + ESP8266)           Backend (Node.js + SQLite)              Front end (your pages)
 ┌────────────────────┐  POST     ┌─────────────────────────────┐  GET    ┌──────────────────────┐
 │ pH, turbidity, temp│ /api/     │ validate → save → check     │ /api/   │ Login · Dashboard    │
 │ float switch       ├─readings─▶│ limits → open/resolve alerts│◀─state──┤ Sensor Details       │
 └────────────────────┘           └─────────────────────────────┘         │ Alerts (acknowledge) │
   (or the demo simulator)                                                └──────────────────────┘
```

## What was added to your front end

| Page | Before | Now |
|---|---|---|
| Login | any password worked | real login (JWT token), error on wrong password, "Remember session" |
| Dashboard | fake numbers in `localStorage` | live pH / turbidity / temperature from the server, refreshed every 3 s |
| Sensor Details | charts of fake data | charts + table built from the **database history** |
| Alerts | alerts computed in the browser | alerts **stored in the database**, "Acknowledge" is saved, auto-resolve when water recovers |

Your design (`style.css`, layout, buttons) is unchanged. Only `shared.js` and the `<script>` part of each page changed.
`main.js` is an old unused file from the original project; nothing loads it.

## Requirements
* **Node.js 22.13 or newer** (`node -v`). The back end has **no npm packages** to install — it uses Node's built-in web server and SQLite.
* The front end uses Vite (as before).

## Run it (two options)

### A) Development — two terminals
```bash
# Terminal 1 – backend
cd backend
cp .env.example .env        # optional: change secrets
npm start                   # http://localhost:4000

# Terminal 2 – front end
cd frontend
npm install
npm run dev                 # http://localhost:3000  (it forwards /api to the backend)
```
Open **http://localhost:3000** and sign in with **surveillance.officer@group9.org / aquaPass2026**.

### B) One server (for the presentation)
```bash
cd frontend && npm install && npm run build      # creates frontend/dist
cd ../backend && npm start                       # open http://localhost:4000
```

## Demo data vs. real hardware
Your circuit is built in Tinkercad, which cannot reach the internet, so the backend has a **built-in simulator** (`SIMULATOR=on`, default). It creates readings every 3 s and the six buttons at the bottom of the Dashboard (Low pH, High Turbidity, High Temp, Buoy Tilt, Network Drop) make it produce alert situations.

* When a **real device** (or the script below) sends data, the simulator pauses automatically.
* To use only real data set `SIMULATOR=off` in `.env`.

Pretend to be the ESP8266 from a third terminal:
```bash
cd backend
npm run device                              # normal water
npm run device -- --mode acidic_ph          # pH keeps falling → alert appears on the website
npm run device -- --mode tilt --every 5
```

### What the ESP8266 must send
```
POST http://<computer-ip>:4000/api/readings
x-api-key: g9-device-key            (value of DEVICE_API_KEY in .env)
Content-Type: application/json

{ "ph": 7.25, "turbidity": 12.4, "temperature": 26.8, "floating": true }
```
`floating` = state of the floating switch (D3). `false` raises the *Buoy Tilt* alert. Optional: `rssi`, `pitch`, `roll`. Numbers may be sent as text (`"7.25"`). Reply `201` = saved, `400` = a value is invalid (the message says which), `401` = wrong key.

Quick test without any hardware:
```bash
curl -X POST http://localhost:4000/api/readings -H "x-api-key: g9-device-key" \
     -H "Content-Type: application/json" -d '{"ph":5.9,"turbidity":3,"temperature":25}'
```

## Alert rules (change them with `PUT /api/thresholds`)
| Alert | Triggers when | Severity |
|---|---|---|
| ALT-PH-LOW / ALT-PH-HIGH | pH < 6.5 or pH > 8.5 | High Warning |
| ALT-TURB-HIGH | turbidity > 10 NTU | Critical Alarm |
| ALT-TEMP-HIGH | temperature > 30 °C | High Warning |
| ALT-FLOAT-TILT | float switch reports not floating | Critical Alarm |
| ALT-NET-OFFLINE | no data for 30 s (`OFFLINE_AFTER_SEC`) | Critical Alarm |

An alert is **opened** once, kept up to date while the problem continues, and **resolved** automatically when readings are normal again. *Acknowledge* means "an officer has seen it" and does not hide it until it is resolved.

## API reference
| Method & path | Who | Purpose |
|---|---|---|
| `POST /api/auth/login` | public | `{username,password}` → `{token,user}` |
| `GET /api/auth/me` | user | who am I |
| `POST /api/readings` | **device key** | store one reading |
| `GET /api/readings?limit=&from=&to=` | user | history (newest first, max 500) |
| `GET /api/readings/latest` | user | newest reading |
| `GET /api/state` | user | everything the pages need in one call |
| `GET /api/alerts?status=active\|resolved\|all` | user | alert list |
| `POST /api/alerts/:id/acknowledge` | user | acknowledge an alert |
| `GET /api/thresholds` · `PUT /api/thresholds` | user · admin | read / change limits |
| `POST /api/simulation` | user | `{mode}` – drives the demo buttons |
| `GET /api/health` | public | server is alive |

"user" = send `Authorization: Bearer <token>` from the login call.

## Project layout
```
backend/
  server.js            start-up message + entry point
  src/app.js           builds the server and connects all parts
  src/http.js          tiny router + JSON helpers (no Express needed)
  src/routes/*.js      the endpoints (auth, readings, alerts, state)
  src/readings.js      validate → save → query readings
  src/alerts.js        ★ alert rules (open / update / resolve)
  src/simulator.js     demo data generator
  src/auth.js          password hashing + JWT
  src/db.js            SQLite tables
  scripts/             device-simulator.js, create-user.js
  test/api.test.js     21 automated tests  →  npm test
frontend/
  shared.js            ★ API client + login session (replaces the old fake data)
  index / dashboard / sensors / alerts .html
```
Data is stored in `backend/data/water.db` (delete that file to start fresh). Add another user: `npm run create-user -- name@example.com Password123 officer`.

## Good to know
* **Security before sharing the project:** set your own `JWT_SECRET` and `DEVICE_API_KEY` in `backend/.env`; the defaults are public.
* **Wording mismatch:** your circuit diagram uses an **ESP8266 Wi-Fi module**, but the pages say "SIM 4G LTE / NB-IoT". The back end doesn't care, but you may want to change that text so your report and website agree.
* The old `dist/` folder was left out because it contained the previous (fake-data) build — run `npm run build` to create a fresh one.
