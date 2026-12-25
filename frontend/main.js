import Chart from 'chart.js/auto';

// ==========================================================================
// STATE MANAGEMENT & TELEMETRY INITIAL VALUES
// ==========================================================================
const state = {
  isLoggedIn: false,
  activeScreen: 'screen-login',
  connection: {
    online: true,
    carrier: 'WaterNet Cellular IoT',
    type: 'SIM 4G LTE',
    rssi: -68,
  },
  sensor: {
    ph: 7.42,
    turbidity: 4.18,
    temperature: 24.6,
    floating: {
      status: 'Upright & Floating',
      isTilted: false,
      pitch: 1.2,
      roll: 0.8,
      depth: 0.45,
    },
    lastUpdated: new Date(),
  },
  simulationMode: 'normal', // 'normal', 'acidic_ph', 'high_turbidity', 'high_temp', 'tilt', 'network_drop'
  historicalLogs: [],
  activeAlerts: [],
  charts: {
    ph: null,
    turbidity: null,
    temp: null,
    range: '1h'
  }
};

// ==========================================================================
// INITIALIZATION
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
  initWaterCanvas();
  setupNavigation();
  setupLoginForm();
  setupSimulationControls();
  setupAlertActions();
  setupDataFilters();
  generateInitialHistory();
  
  // Start 3-second live telemetry loop
  setInterval(tickTelemetry, 3000);
});


// ==========================================================================
// 1. DYNAMIC WATER WAVE CANVAS
// ==========================================================================
function initWaterCanvas() {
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

    // Draw bottom subtle waves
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


// ==========================================================================
// 2. SCREEN ROUTER & NAVIGATION
// ==========================================================================
function setupNavigation() {
  const navBtns = document.querySelectorAll('.nav-btn');
  navBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      const targetId = btn.getAttribute('data-target');
      switchScreen(targetId);
    });
  });

  const logoutBtn = document.getElementById('logoutBtn');
  if (logoutBtn) {
    logoutBtn.addEventListener('click', () => {
      state.isLoggedIn = false;
      document.getElementById('mainHeader').classList.add('hidden');
      document.getElementById('mainFooter').classList.add('hidden');
      switchScreen('screen-login');
    });
  }
}

function switchScreen(screenId) {
  state.activeScreen = screenId;
  const sections = document.querySelectorAll('.screen-section');
  sections.forEach(sec => {
    if (sec.id === screenId) {
      sec.classList.remove('hidden');
      sec.classList.add('active');
    } else {
      sec.classList.add('hidden');
      sec.classList.remove('active');
    }
  });

  // Update navbar active state
  document.querySelectorAll('.nav-btn').forEach(btn => {
    if (btn.getAttribute('data-target') === screenId) {
      btn.classList.add('active');
    } else {
      btn.classList.remove('active');
    }
  });

  // If navigating to Sensor Details screen, ensure charts are rendered/updated
  if (screenId === 'screen-sensors') {
    initOrUpdateCharts();
    renderHistoricalTable();
  } else if (screenId === 'screen-alerts') {
    renderAlertsScreen();
  }
}


// ==========================================================================
// 3. LOGIN SCREEN HANDLERS
// ==========================================================================
function setupLoginForm() {
  const form = document.getElementById('loginForm');
  const quickDemoBtn = document.getElementById('quickDemoBtn');

  function doLogin() {
    state.isLoggedIn = true;
    document.getElementById('mainHeader').classList.remove('hidden');
    document.getElementById('mainFooter').classList.remove('hidden');
    switchScreen('screen-dashboard');
    updateDashboardUI();
  }

  if (form) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      doLogin();
    });
  }

  if (quickDemoBtn) {
    quickDemoBtn.addEventListener('click', () => {
      doLogin();
    });
  }
}


// ==========================================================================
// 4. TELEMETRY GENERATOR & SIMULATION LOGIC
// ==========================================================================
function tickTelemetry() {
  state.sensor.lastUpdated = new Date();

  if (state.simulationMode === 'normal') {
    // Subtle realistic variations around normal values
    state.sensor.ph = Math.max(6.6, Math.min(8.2, state.sensor.ph + (Math.random() * 0.08 - 0.04)));
    state.sensor.turbidity = Math.max(1.5, Math.min(6.5, state.sensor.turbidity + (Math.random() * 0.4 - 0.2)));
    state.sensor.temperature = Math.max(20.0, Math.min(27.0, state.sensor.temperature + (Math.random() * 0.2 - 0.1)));
    state.connection.online = true;
    state.sensor.floating.isTilted = false;
    state.sensor.floating.status = 'Upright & Floating';
    state.sensor.floating.pitch = (Math.random() * 2).toFixed(1);
    state.sensor.floating.roll = (Math.random() * 1.5).toFixed(1);
  } 
  else if (state.simulationMode === 'acidic_ph') {
    state.sensor.ph = Math.max(5.2, state.sensor.ph - 0.3);
  } 
  else if (state.simulationMode === 'high_turbidity') {
    state.sensor.turbidity = Math.min(18.5, state.sensor.turbidity + 1.2);
  } 
  else if (state.simulationMode === 'high_temp') {
    state.sensor.temperature = Math.min(34.8, state.sensor.temperature + 0.8);
  } 
  else if (state.simulationMode === 'tilt') {
    state.sensor.floating.isTilted = true;
    state.sensor.floating.status = 'WARNING: Buoy Capsize / Tilt';
    state.sensor.floating.pitch = (35 + Math.random() * 8).toFixed(1);
    state.sensor.floating.roll = (22 + Math.random() * 6).toFixed(1);
  } 
  else if (state.simulationMode === 'network_drop') {
    state.connection.online = false;
  }

  // Round values
  state.sensor.ph = parseFloat(state.sensor.ph.toFixed(2));
  state.sensor.turbidity = parseFloat(state.sensor.turbidity.toFixed(2));
  state.sensor.temperature = parseFloat(state.sensor.temperature.toFixed(1));

  // Push record into history
  pushHistoryLogRecord();

  // Evaluate 5 Warning Categories
  evaluateAlerts();

  // Update UI if user is on relevant screen
  if (state.isLoggedIn) {
    updateDashboardUI();
    if (state.activeScreen === 'screen-sensors') {
      appendDataToCharts();
      renderHistoricalTable();
    } else if (state.activeScreen === 'screen-alerts') {
      renderAlertsScreen();
    }
  }
}

function pushHistoryLogRecord() {
  const newLog = {
    timestamp: state.sensor.lastUpdated.toLocaleTimeString(),
    ph: state.sensor.ph,
    turbidity: state.sensor.turbidity,
    temp: state.sensor.temperature,
    floating: state.sensor.floating.status,
    network: state.connection.online ? '4G LTE Online' : 'OFFLINE / Packet Drop',
    alertTriggered: getActiveAlertSummary()
  };
  state.historicalLogs.unshift(newLog);
  if (state.historicalLogs.length > 50) {
    state.historicalLogs.pop();
  }
}

function getActiveAlertSummary() {
  if (!state.connection.online) return 'SIM Network Warning';
  if (state.sensor.ph < 6.5) return 'Low pH Warning';
  if (state.sensor.ph > 8.5) return 'High pH Warning';
  if (state.sensor.turbidity > 10.0) return 'High Turbidity Warning';
  if (state.sensor.temperature > 30.0) return 'High Temperature Warning';
  if (state.sensor.floating.isTilted) return 'Floating Sensor Warning';
  return 'None (Normal)';
}

function generateInitialHistory() {
  const now = new Date();
  for (let i = 20; i >= 1; i--) {
    const pastTime = new Date(now.getTime() - i * 60000);
    const phVal = (7.2 + Math.sin(i) * 0.3).toFixed(2);
    const turbVal = (3.8 + Math.cos(i) * 0.8).toFixed(2);
    const tempVal = (24.2 + Math.sin(i * 0.5) * 0.6).toFixed(1);
    
    state.historicalLogs.push({
      timestamp: pastTime.toLocaleTimeString(),
      ph: parseFloat(phVal),
      turbidity: parseFloat(turbVal),
      temp: parseFloat(tempVal),
      floating: 'Upright & Floating',
      network: '4G LTE Online',
      alertTriggered: 'None (Normal)'
    });
  }
}


// ==========================================================================
// 5. SCREEN 2: DASHBOARD UI UPDATES
// ==========================================================================
function updateDashboardUI() {
  // Connection status pill
  const connPill = document.getElementById('globalConnPill');
  const connLabel = document.getElementById('globalConnLabel');
  const dashConnVal = document.getElementById('dashConnStatusVal');

  if (state.connection.online) {
    if (connPill) connPill.className = 'live-status-pill online';
    if (connLabel) connLabel.textContent = 'SIM Online (4G)';
    if (dashConnVal) {
      dashConnVal.textContent = 'Connected';
      dashConnVal.className = 'metric-value text-emerald';
    }
  } else {
    if (connPill) connPill.className = 'live-status-pill offline';
    if (connLabel) connLabel.textContent = 'SIM Signal Lost';
    if (dashConnVal) {
      dashConnVal.textContent = 'Disconnected';
      dashConnVal.className = 'metric-value text-red';
    }
  }

  // pH Value
  const phValEl = document.getElementById('dashPhValue');
  const phPointer = document.getElementById('phPointer');
  const phBadge = document.getElementById('phStatusBadge');
  if (phValEl) phValEl.textContent = state.sensor.ph.toFixed(2);
  
  if (phPointer) {
    // Map pH 0-14 to 0-100%
    const pct = Math.max(0, Math.min(100, (state.sensor.ph / 14) * 100));
    phPointer.style.left = `${pct}%`;
  }
  
  if (phBadge) {
    if (state.sensor.ph < 6.5) {
      phBadge.textContent = 'WARNING: Low pH (Acidic Spill)';
      phBadge.className = 'status-pill-sub text-red';
    } else if (state.sensor.ph > 8.5) {
      phBadge.textContent = 'WARNING: High pH (Alkaline Spike)';
      phBadge.className = 'status-pill-sub text-red';
    } else {
      phBadge.textContent = 'Optimal Range (6.5 - 8.5)';
      phBadge.className = 'status-pill-sub text-emerald';
    }
  }

  // Turbidity
  const turbValEl = document.getElementById('dashTurbidityValue');
  const turbProgress = document.getElementById('turbidityProgress');
  const turbBadge = document.getElementById('turbidityStatusBadge');
  if (turbValEl) turbValEl.textContent = state.sensor.turbidity.toFixed(2);
  
  if (turbProgress) {
    const turbPct = Math.max(0, Math.min(100, (state.sensor.turbidity / 20) * 100));
    turbProgress.style.width = `${turbPct}%`;
  }
  
  if (turbBadge) {
    if (state.sensor.turbidity > 10.0) {
      turbBadge.textContent = 'CRITICAL: High Turbidity (> 10 NTU)';
      turbBadge.className = 'status-pill-sub text-red';
    } else {
      turbBadge.textContent = 'Clear / Normal (< 5 NTU)';
      turbBadge.className = 'status-pill-sub text-emerald';
    }
  }

  // Temperature
  const tempValEl = document.getElementById('dashTempValue');
  const tempFahrEl = document.getElementById('tempFahrenheit');
  const tempBadge = document.getElementById('tempStatusBadge');
  if (tempValEl) tempValEl.textContent = state.sensor.temperature.toFixed(1);
  if (tempFahrEl) {
    const fahr = (state.sensor.temperature * 9/5 + 32).toFixed(1);
    tempFahrEl.textContent = `${fahr} °F`;
  }
  if (tempBadge) {
    if (state.sensor.temperature > 30.0) {
      tempBadge.textContent = 'WARNING: High Thermal Spike (> 30°C)';
      tempBadge.className = 'status-pill-sub text-red';
    } else {
      tempBadge.textContent = 'Normal Water Temp (15 - 28°C)';
      tempBadge.className = 'status-pill-sub text-emerald';
    }
  }

  // Floating Status Widget
  const buoyWidget = document.getElementById('buoyWidget');
  const floatValEl = document.getElementById('dashFloatingStatusVal');
  const pitchVal = document.getElementById('pitchVal');
  const rollVal = document.getElementById('rollVal');

  if (pitchVal) pitchVal.textContent = `${state.sensor.floating.pitch}°`;
  if (rollVal) rollVal.textContent = `${state.sensor.floating.roll}°`;

  if (state.sensor.floating.isTilted) {
    if (buoyWidget) buoyWidget.className = 'buoy-graphic tilted';
    if (floatValEl) {
      floatValEl.textContent = 'WARNING: Buoy Capsize / Tilt';
      floatValEl.className = 'metric-value text-red';
    }
  } else {
    if (buoyWidget) buoyWidget.className = 'buoy-graphic upright';
    if (floatValEl) {
      floatValEl.textContent = 'Upright & Floating';
      floatValEl.className = 'metric-value text-cyan';
    }
  }

  // Last updated time
  const timeEl = document.getElementById('dashLastUpdatedTime');
  if (timeEl) {
    timeEl.textContent = state.sensor.lastUpdated.toLocaleTimeString();
  }
}

function setupSimulationControls() {
  const btnNormal = document.getElementById('simNormalBtn');
  const btnAcidic = document.getElementById('simAcidicPhBtn');
  const btnTurb = document.getElementById('simTurbidityBtn');
  const btnTemp = document.getElementById('simHighTempBtn');
  const btnTilt = document.getElementById('simTiltBtn');
  const btnSignal = document.getElementById('simSignalLossBtn');

  if (btnNormal) btnNormal.addEventListener('click', () => { state.simulationMode = 'normal'; tickTelemetry(); });
  if (btnAcidic) btnAcidic.addEventListener('click', () => { state.simulationMode = 'acidic_ph'; tickTelemetry(); });
  if (btnTurb) btnTurb.addEventListener('click', () => { state.simulationMode = 'high_turbidity'; tickTelemetry(); });
  if (btnTemp) btnTemp.addEventListener('click', () => { state.simulationMode = 'high_temp'; tickTelemetry(); });
  if (btnTilt) btnTilt.addEventListener('click', () => { state.simulationMode = 'tilt'; tickTelemetry(); });
  if (btnSignal) btnSignal.addEventListener('click', () => { state.simulationMode = 'network_drop'; tickTelemetry(); });
}


// ==========================================================================
// 6. SCREEN 3: CHARTS & HISTORICAL LOGS
// ==========================================================================
function initOrUpdateCharts() {
  const phCanvas = document.getElementById('phChartCanvas');
  const turbCanvas = document.getElementById('turbidityChartCanvas');
  const tempCanvas = document.getElementById('tempChartCanvas');

  if (!phCanvas || !turbCanvas || !tempCanvas) return;

  const labels = state.historicalLogs.slice(0, 15).reverse().map(l => l.timestamp);
  const phData = state.historicalLogs.slice(0, 15).reverse().map(l => l.ph);
  const turbData = state.historicalLogs.slice(0, 15).reverse().map(l => l.turbidity);
  const tempData = state.historicalLogs.slice(0, 15).reverse().map(l => l.temp);

  // Common chart styling options
  const commonOptions = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: { legend: { display: false } },
    scales: {
      x: {
        grid: { color: 'rgba(255, 255, 255, 0.05)' },
        ticks: { color: '#94a3b8', font: { size: 10 } }
      },
      y: {
        grid: { color: 'rgba(255, 255, 255, 0.05)' },
        ticks: { color: '#94a3b8', font: { size: 10 } }
      }
    }
  };

  // pH Chart
  if (!state.charts.ph) {
    state.charts.ph = new Chart(phCanvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'pH Level',
          data: phData,
          borderColor: '#06b6d4',
          backgroundColor: 'rgba(6, 182, 212, 0.1)',
          fill: true,
          tension: 0.4
        }]
      },
      options: commonOptions
    });
  }

  // Turbidity Chart
  if (!state.charts.turbidity) {
    state.charts.turbidity = new Chart(turbCanvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Turbidity (NTU)',
          data: turbData,
          borderColor: '#f59e0b',
          backgroundColor: 'rgba(245, 158, 11, 0.1)',
          fill: true,
          tension: 0.4
        }]
      },
      options: commonOptions
    });
  }

  // Temperature Chart
  if (!state.charts.temp) {
    state.charts.temp = new Chart(tempCanvas, {
      type: 'line',
      data: {
        labels: labels,
        datasets: [{
          label: 'Temperature (°C)',
          data: tempData,
          borderColor: '#ef4444',
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          fill: true,
          tension: 0.4
        }]
      },
      options: commonOptions
    });
  }
}

function appendDataToCharts() {
  if (!state.charts.ph) return;

  const currentLog = state.historicalLogs[0];
  if (!currentLog) return;

  [state.charts.ph, state.charts.turbidity, state.charts.temp].forEach(chart => {
    if (!chart) return;
    chart.data.labels.push(currentLog.timestamp);
    if (chart.data.labels.length > 20) chart.data.labels.shift();
  });

  state.charts.ph.data.datasets[0].data.push(currentLog.ph);
  if (state.charts.ph.data.datasets[0].data.length > 20) state.charts.ph.data.datasets[0].data.shift();
  state.charts.ph.update();

  state.charts.turbidity.data.datasets[0].data.push(currentLog.turbidity);
  if (state.charts.turbidity.data.datasets[0].data.length > 20) state.charts.turbidity.data.datasets[0].data.shift();
  state.charts.turbidity.update();

  state.charts.temp.data.datasets[0].data.push(currentLog.temp);
  if (state.charts.temp.data.datasets[0].data.length > 20) state.charts.temp.data.datasets[0].data.shift();
  state.charts.temp.update();

  // Update current header labels
  const phEl = document.getElementById('chartCurrentPh');
  const turbEl = document.getElementById('chartCurrentTurb');
  const tempEl = document.getElementById('chartCurrentTemp');

  if (phEl) phEl.textContent = `${currentLog.ph.toFixed(2)} pH`;
  if (turbEl) turbEl.textContent = `${currentLog.turbidity.toFixed(2)} NTU`;
  if (tempEl) tempEl.textContent = `${currentLog.temp.toFixed(1)} °C`;
}

function renderHistoricalTable(filterQuery = '') {
  const tbody = document.getElementById('readingsTableBody');
  if (!tbody) return;

  tbody.innerHTML = '';

  const logsToDisplay = state.historicalLogs.filter(log => {
    if (!filterQuery) return true;
    const query = filterQuery.toLowerCase();
    return (
      log.timestamp.toLowerCase().includes(query) ||
      log.alertTriggered.toLowerCase().includes(query) ||
      log.floating.toLowerCase().includes(query)
    );
  });

  logsToDisplay.forEach(log => {
    const tr = document.createElement('tr');
    
    let alertBadgeClass = 'badge-ok';
    if (log.alertTriggered !== 'None (Normal)') {
      alertBadgeClass = log.alertTriggered.includes('CRITICAL') || log.alertTriggered.includes('Warning') ? 'badge-critical' : 'badge-warning';
    }

    tr.innerHTML = `
      <td><strong>${log.timestamp}</strong></td>
      <td>${log.ph.toFixed(2)}</td>
      <td>${log.turbidity.toFixed(2)} NTU</td>
      <td>${log.temp.toFixed(1)} °C</td>
      <td>${log.floating}</td>
      <td>${log.network}</td>
      <td><span class="badge-tag ${alertBadgeClass}">${log.alertTriggered}</span></td>
    `;
    tbody.appendChild(tr);
  });
}

function setupDataFilters() {
  const searchInput = document.getElementById('tableSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      renderHistoricalTable(e.target.value);
    });
  }

  const exportBtn = document.getElementById('exportCsvBtn');
  if (exportBtn) {
    exportBtn.addEventListener('click', exportLogsToCsv);
  }

  const tfBtns = document.querySelectorAll('.tf-btn');
  tfBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tfBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
}

function exportLogsToCsv() {
  let csv = 'Timestamp,pH Value,Turbidity (NTU),Temperature (C),Floating Status,Network Status,Alert Triggered\n';
  state.historicalLogs.forEach(log => {
    csv += `"${log.timestamp}",${log.ph},${log.turbidity},${log.temp},"${log.floating}","${log.network}","${log.alertTriggered}"\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Group9_Water_Quality_Logs_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}


// ==========================================================================
// 7. SCREEN 4: ALERTS EVALUATOR & WARNING CENTER
// ==========================================================================
function evaluateAlerts() {
  const newAlerts = [];

  // 1. High/Low pH Warning
  if (state.sensor.ph < 6.5) {
    newAlerts.push({
      id: 'ALT-PH-LOW',
      category: 'High/Low pH Warning',
      condition: `pH Level ${state.sensor.ph.toFixed(2)} is below min threshold (6.5)`,
      severity: 'High Warning',
      timestamp: new Date().toLocaleTimeString()
    });
  } else if (state.sensor.ph > 8.5) {
    newAlerts.push({
      id: 'ALT-PH-HIGH',
      category: 'High/Low pH Warning',
      condition: `pH Level ${state.sensor.ph.toFixed(2)} is above max threshold (8.5)`,
      severity: 'High Warning',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  // 2. High Turbidity Warning
  if (state.sensor.turbidity > 10.0) {
    newAlerts.push({
      id: 'ALT-TURB-HIGH',
      category: 'High Turbidity Warning',
      condition: `Turbidity ${state.sensor.turbidity.toFixed(2)} NTU exceeds limit (10.0 NTU)`,
      severity: 'Critical Alarm',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  // 3. High Temperature Warning
  if (state.sensor.temperature > 30.0) {
    newAlerts.push({
      id: 'ALT-TEMP-HIGH',
      category: 'High Temperature Warning',
      condition: `Water Temp ${state.sensor.temperature.toFixed(1)}°C exceeds threshold (30.0°C)`,
      severity: 'High Warning',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  // 4. Floating Sensor / Device Warning
  if (state.sensor.floating.isTilted) {
    newAlerts.push({
      id: 'ALT-FLOAT-TILT',
      category: 'Floating Sensor Warning',
      condition: `Buoy Tilt detected (${state.sensor.floating.pitch}° Pitch). Risk of capsize.`,
      severity: 'Critical Alarm',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  // 5. SIM / Network Connection Warning
  if (!state.connection.online) {
    newAlerts.push({
      id: 'ALT-NET-OFFLINE',
      category: 'SIM Network Connection Warning',
      condition: '4G LTE SIM Connection drop. Telemetry packets buffering locally.',
      severity: 'Critical Alarm',
      timestamp: new Date().toLocaleTimeString()
    });
  }

  state.activeAlerts = newAlerts;

  // Update navbar global badge count
  const badge = document.getElementById('globalAlertBadge');
  if (badge) {
    badge.textContent = state.activeAlerts.length;
    if (state.activeAlerts.length > 0) {
      badge.style.display = 'inline-block';
    } else {
      badge.style.display = 'inline-block';
    }
  }
}

function renderAlertsScreen() {
  // Category status tags
  const phStatus = document.getElementById('cat-ph-status');
  const turbStatus = document.getElementById('cat-turb-status');
  const tempStatus = document.getElementById('cat-temp-status');
  const floatStatus = document.getElementById('cat-float-status');
  const networkStatus = document.getElementById('cat-network-status');

  if (phStatus) {
    if (state.sensor.ph < 6.5 || state.sensor.ph > 8.5) {
      phStatus.innerHTML = `<span class="status-tag tag-warn">WARNING (${state.sensor.ph.toFixed(2)} pH)</span>`;
    } else {
      phStatus.innerHTML = `<span class="status-tag tag-ok">Normal (${state.sensor.ph.toFixed(2)} pH)</span>`;
    }
  }

  if (turbStatus) {
    if (state.sensor.turbidity > 10.0) {
      turbStatus.innerHTML = `<span class="status-tag tag-crit">HIGH TURBIDITY (${state.sensor.turbidity.toFixed(2)} NTU)</span>`;
    } else {
      turbStatus.innerHTML = `<span class="status-tag tag-ok">Normal (${state.sensor.turbidity.toFixed(2)} NTU)</span>`;
    }
  }

  if (tempStatus) {
    if (state.sensor.temperature > 30.0) {
      tempStatus.innerHTML = `<span class="status-tag tag-warn">HIGH TEMP (${state.sensor.temperature.toFixed(1)} °C)</span>`;
    } else {
      tempStatus.innerHTML = `<span class="status-tag tag-ok">Normal (${state.sensor.temperature.toFixed(1)} °C)</span>`;
    }
  }

  if (floatStatus) {
    if (state.sensor.floating.isTilted) {
      floatStatus.innerHTML = `<span class="status-tag tag-crit">TILT / CAPSIZE DETECTED</span>`;
    } else {
      floatStatus.innerHTML = `<span class="status-tag tag-ok">Upright & Stable</span>`;
    }
  }

  if (networkStatus) {
    if (!state.connection.online) {
      networkStatus.innerHTML = `<span class="status-tag tag-crit">SIM SIGNAL OFFLINE</span>`;
    } else {
      networkStatus.innerHTML = `<span class="status-tag tag-ok">4G LTE Online</span>`;
    }
  }

  // Render Alerts Table
  const tbody = document.getElementById('alertsLogTableBody');
  const countBadge = document.getElementById('activeAlertCount');
  if (!tbody) return;

  tbody.innerHTML = '';
  if (countBadge) countBadge.textContent = `${state.activeAlerts.length} Active Warnings`;

  if (state.activeAlerts.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="7" style="text-align: center; padding: 2rem; color: #94a3b8;">
          <span style="color: #10b981; font-weight: 600;">✓ All Water Parameters & Buoy Systems Operating Normally.</span>
        </td>
      </tr>
    `;
    return;
  }

  state.activeAlerts.forEach(alt => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><strong style="color: #06b6d4;">${alt.id}</strong></td>
      <td>${alt.timestamp}</td>
      <td><strong>${alt.category}</strong></td>
      <td>${alt.condition}</td>
      <td><span class="badge-tag ${alt.severity.includes('Critical') ? 'badge-critical' : 'badge-warning'}">${alt.severity}</span></td>
      <td><span class="badge-tag badge-warning">Active Trigger</span></td>
      <td><button class="action-ack-btn" onclick="alert('Alert ${alt.id} acknowledged by surveillance officer.')">Acknowledge</button></td>
    `;
    tbody.appendChild(tr);
  });
}

function setupAlertActions() {
  const clearBtn = document.getElementById('clearAlertsBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      state.simulationMode = 'normal';
      tickTelemetry();
      alert('Reset to normal telemetry stream. Warnings cleared.');
    });
  }
}
