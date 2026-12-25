// ==========================================================================
// SHARED API CLIENT + UI HELPERS (used by every page)
//
// Before: this file faked the sensors and kept everything in localStorage.
// Now:    the real data lives on the server. This file
//           1. logs in / out and remembers the login token,
//           2. fetches the latest state from the backend (GET /api/state),
//           3. keeps a copy in memory so the pages can read it with getStore().
// ==========================================================================

const TOKEN_KEY = 'g9_token';
const USER_KEY = 'g9_user';

// In development Vite forwards "/api" to the backend (see vite.config.js).
// If the front end is hosted somewhere else, set VITE_API_URL=https://your-server in a .env file.
const API_BASE = import.meta.env?.VITE_API_URL ?? '';

// ---------- Login session ----------

// "Remember session" ticked -> localStorage (survives closing the browser).
// Not ticked            -> sessionStorage (cleared when the tab closes).
export function getToken() {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function clearSession() {
  for (const storage of [localStorage, sessionStorage]) {
    storage.removeItem(TOKEN_KEY);
    storage.removeItem(USER_KEY);
  }
}

export async function login(username, password, remember = true) {
  const data = await api('/api/auth/login', { method: 'POST', body: { username, password } });
  clearSession();
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem(TOKEN_KEY, data.token);
  storage.setItem(USER_KEY, JSON.stringify(data.user));
  return data.user;
}

export function logout() {
  clearSession();
}

// Call at the top of every protected page. Sends the visitor to the login page if not signed in.
export function requireAuth() {
  if (getToken()) return true;
  window.location.replace('./index.html');
  return false;
}

// ---------- Talking to the backend ----------

export async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Cannot reach the server. Is the backend running?');
  }

  const data = await response.json().catch(() => ({}));

  // Token expired or invalid -> back to the login page (but not for a wrong password on the login form itself).
  if (response.status === 401 && path !== '/api/auth/login') {
    clearSession();
    window.location.replace('./index.html');
    throw new Error('Session expired. Please sign in again.');
  }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}

// ---------- Shared state (a copy of the server's data, refreshed every few seconds) ----------

const formatTime = (iso) => new Date(iso).toLocaleTimeString();

let store = {
  isLoggedIn: false,
  connection: { online: true, carrier: '', type: '', rssi: 0 },
  sensor: {
    ph: 0,
    turbidity: 0,
    temperature: 0,
    floating: { status: 'Waiting for data...', isTilted: false, pitch: 0, roll: 0 },
    lastUpdated: 'Waiting for data...',
  },
  simulation: { enabled: false, mode: 'normal', deviceActive: false },
  simulationMode: 'normal',
  historicalLogs: [],
  activeAlerts: [],
};

// The pages read this synchronously (same as before).
export function getStore() {
  return store;
}

// Fetch the newest data from the server. Pages call this every 3 seconds.
export async function refreshStore() {
  const state = await api('/api/state');
  store = {
    ...state,
    isLoggedIn: true,
    sensor: { ...state.sensor, lastUpdated: state.sensor.lastUpdated ? formatTime(state.sensor.lastUpdated) : 'Waiting for data...' },
    historicalLogs: state.historicalLogs.map((log) => ({ ...log, timestamp: formatTime(log.timestamp) })),
    // The pages show "id" as the alert code (ALT-PH-LOW); "dbId" is what the server needs to acknowledge it.
    activeAlerts: state.activeAlerts.map((alert) => ({ ...alert, dbId: alert.id, id: alert.code, timestamp: formatTime(alert.timestamp) })),
  };
  return store;
}

// Dashboard demo buttons (Normal / Low pH / High turbidity ...). The server generates the matching data.
export async function setSimulationMode(mode) {
  const result = await api('/api/simulation', { method: 'POST', body: { mode } });
  await refreshStore();
  return result;
}

export async function acknowledgeAlert(dbId) {
  await api(`/api/alerts/${dbId}/acknowledge`, { method: 'POST' });
  await refreshStore();
}

// Render Header & Navigation across multi-pages
export function renderHeader(activePageName) {
  const headerEl = document.getElementById('mainHeader');
  if (!headerEl) return;

  const store = getStore();
  const alertCount = store.activeAlerts ? store.activeAlerts.length : 0;

  headerEl.innerHTML = `
    <div class="header-left">
      <a href="./dashboard.html" class="brand-logo" style="text-decoration:none;">
        <svg class="logo-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>
        </svg>
        <div class="brand-text">
          <span class="group-tag">GROUP-9 SYSTEM</span>
          <h1 class="brand-title">AquaPulse Surveillance</h1>
        </div>
      </a>
    </div>

    <nav class="nav-tabs">
      <a href="./dashboard.html" class="nav-btn ${activePageName === 'dashboard' ? 'active' : ''}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
        Dashboard
      </a>
      <a href="./sensors.html" class="nav-btn ${activePageName === 'sensors' ? 'active' : ''}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3"/></svg>
        Sensor Details
      </a>
      <a href="./alerts.html" class="nav-btn ${activePageName === 'alerts' ? 'active' : ''}">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
        Alerts
        <span class="alert-badge" id="globalAlertBadge">${alertCount}</span>
      </a>
    </nav>

    <div class="header-right">
      <div class="live-status-pill ${store.connection.online ? 'online' : 'offline'}" id="globalConnPill">
        <span class="pulse-dot"></span>
        <span>${store.connection.online ? 'SIM Online (4G)' : 'SIM Offline'}</span>
      </div>
      <a href="./index.html" class="logout-btn" id="logoutBtn" title="Sign Out">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
      </a>
    </div>
  `;

  headerEl.querySelector('#logoutBtn')?.addEventListener('click', logout);
}

// Water wave background initializer
export function initWaterCanvas() {
  const canvas = document.getElementById('waterWaveCanvas');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  let step = 0;

  function resize() {
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
  }
  window.addEventListener('resize', resize);
  resize();

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    step += 0.015;

    ctx.fillStyle = 'rgba(6, 182, 212, 0.04)';
    ctx.beginPath();
    ctx.moveTo(0, canvas.height);
    for (let x = 0; x < canvas.width; x += 10) {
      const y = Math.sin(x * 0.005 + step) * 20 + canvas.height - 120;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(canvas.width, canvas.height);
    ctx.fill();

    ctx.fillStyle = 'rgba(59, 130, 246, 0.03)';
    ctx.beginPath();
    ctx.moveTo(0, canvas.height);
    for (let x = 0; x < canvas.width; x += 10) {
      const y = Math.cos(x * 0.007 - step) * 15 + canvas.height - 90;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(canvas.width, canvas.height);
    ctx.fill();

    requestAnimationFrame(draw);
  }
  draw();
}
