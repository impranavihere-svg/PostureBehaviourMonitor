/**
 * Main application coordinator for Posture Behaviour Monitor (Milestone 3).
 * Integrates webcam streaming, MediaPipe pose detection, posture calculations,
 * personalized calibration, temporal persistence tracking, Web Audio alerts,
 * and session event logging.
 */
import { startCamera, stopCamera } from './modules/camera.js';
import { initPoseLandmarker, detectPose } from './modules/poseDetector.js';
import { PoseVisualizer } from './modules/visualizer.js';
import { UIController } from './modules/ui.js';
import { calculatePostureMetrics } from './modules/postureCalculator.js';
import {
  loadStoredBaseline,
  removeStoredBaseline,
  calculateAllDeviations,
  CalibrationSession
} from './modules/calibration.js';
import { audioAlert } from './modules/audioAlert.js';
import { PostureMonitor } from './modules/postureMonitor.js';
import { breakReminder } from './modules/breakReminder.js';
import {
  classifySessionRisk,
  computeDashboardMetrics,
  computeMetricBreakdown,
  computeTimeWindowAnalytics,
  filterAndSortSessions,
  paginateItems,
  renderTrendChart,
  renderMetricBreakdownChart
} from './modules/analytics.js';

const ui = new UIController();
const visualizer = new PoseVisualizer(ui.outputCanvas);
const calibrationSession = new CalibrationSession();
const postureMonitor = new PostureMonitor();

// Configure smart break reminder callbacks
breakReminder.onTrigger = ({ reason }) => {
  const mins = Math.round(breakReminder.breakIntervalMs / 60000);
  const msg = reason === 'snooze_expired'
    ? 'Your 5-minute snooze has ended. Take a moment to step away, stretch, and rest your eyes.'
    : `You've been monitoring continuously for ${mins} minutes. Time to stand up, stretch, and rest your eyes.`;
  ui.showBreakReminder(true, 'Time for a Healthy Break!', msg);
  audioAlert.playBreakChime();
};

breakReminder.onTakeBreak = () => {
  ui.showBreakReminder(false);
  audioAlert.stopBreakChime();
};

breakReminder.onSnooze = () => {
  ui.showBreakReminder(false);
  audioAlert.stopBreakChime();
};

breakReminder.onDismiss = () => {
  ui.showBreakReminder(false);
  audioAlert.stopBreakChime();
};

let isMonitoring = false;
let hasPersonDetected = false;
let animationFrameId = null;
let sessionTimerInterval = null;
let lastVideoTime = -1;
let personalBaseline = null;
let sessionStartedAt = null;
let sessionAlreadySaved = true;
let lastSavedSessionId = null;
let cachedSessions = [];
const insightsButton = document.getElementById('generateInsightsBtn');
const insightsStatus = document.getElementById('insightsStatus');
const insightsPanel = document.getElementById('insightsPanel');
const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8765/api';

/**
 * Resets the current-session AI insights panel and saved session state.
 * Prevents previous session insights or IDs from leaking into a new session.
 */
function resetCurrentInsightsState(statusMessage = 'Stop a monitoring session and save it to generate insights.') {
  lastSavedSessionId = null;
  if (insightsButton) {
    insightsButton.disabled = true;
    insightsButton.textContent = 'Generate AI Posture Insights';
  }
  if (insightsPanel) {
    insightsPanel.hidden = true;
  }
  const fields = ['insightsRisk', 'insightsDuration', 'insightsEvents', 'insightsProvider'];
  for (const id of fields) {
    const el = document.getElementById(id);
    if (el) el.textContent = id === 'insightsProvider' ? '' : '--';
  }
  const summaryEl = document.getElementById('insightsSummary');
  if (summaryEl) summaryEl.replaceChildren();
  const recEl = document.getElementById('insightsRecommendation');
  if (recEl) {
    recEl.replaceChildren();
    recEl.classList.add('hidden');
  }
  const noteEl = document.getElementById('insightsNote');
  if (noteEl) noteEl.textContent = '';
  if (insightsStatus) insightsStatus.textContent = statusMessage;
}

/**
 * Initialize application state from localStorage and fetch saved sessions.
 */
function initApp() {
  personalBaseline = loadStoredBaseline();
  ui.renderBaseline(personalBaseline);

  if (!personalBaseline) {
    ui.setPostureStatus(
      'CALIBRATION_REQUIRED',
      'Please calibrate your normal posture before monitoring deviations.'
    );
  } else {
    ui.setPostureStatus('IDLE', 'Ready to monitor. Click "Start Monitoring"');
  }

  ui.setControlsState({
    isMonitoring: false,
    isInitializing: false,
    isCalibrating: false,
    hasBaseline: Boolean(personalBaseline),
    hasPersonDetected: false
  });

  // Load saved session history on initial page load
  loadSessionHistory();
}

/**
 * Initiates webcam access and starts a new monitoring session.
 */
async function startMonitoring() {
  if (isMonitoring) return;

  // Unlock Web Audio API on user interaction
  await audioAlert.ensureAudioContext();

  ui.clearError();
  ui.showWarningAlert(false);
  ui.setControlsState({
    isMonitoring: false,
    isInitializing: true,
    isCalibrating: false,
    hasBaseline: Boolean(personalBaseline),
    hasPersonDetected: false
  });
  ui.setStatus('Initializing', 'initializing', 'Initializing MediaPipe Pose Landmarker model...');

  try {
    // 1. Initialize Pose Landmarker
    await initPoseLandmarker();

    // 2. Request webcam permission and start stream
    ui.setStatus('Initializing', 'initializing', 'Requesting webcam access...');
    await startCamera(ui.webcam);

    // 3. Prepare visualizer resolution to match stream
    const videoWidth = ui.webcam.videoWidth || 640;
    const videoHeight = ui.webcam.videoHeight || 480;
    visualizer.resize(videoWidth, videoHeight);

    // 4. Begin new monitoring session with completely clean state
    isMonitoring = true;
    hasPersonDetected = false;
    lastVideoTime = -1;

    resetCurrentInsightsState('Monitoring in progress. Stop and save the session to generate insights.');
    postureMonitor.startSession(performance.now());
    breakReminder.start();
    sessionStartedAt = new Date().toISOString();
    sessionAlreadySaved = false;
    ui.updateSessionStats(postureMonitor.getSessionStats());
    ui.renderEventsTable([]);
    ui.showBreakReminder(false);

    // Start 1-second interval to update session duration clock & smart break reminder
    if (sessionTimerInterval) clearInterval(sessionTimerInterval);
    sessionTimerInterval = setInterval(() => {
      if (isMonitoring) {
        ui.updateSessionStats(postureMonitor.getSessionStats());
        if (!calibrationSession.isActive) {
          breakReminder.tick(1000);
        }
      }
    }, 1000);

    ui.showVideoPreview(true);
    ui.setControlsState({
      isMonitoring: true,
      isInitializing: false,
      isCalibrating: false,
      hasBaseline: Boolean(personalBaseline),
      hasPersonDetected: false
    });
    ui.setStatus('Active', 'active', 'Monitoring active - Processing video feed...');

    if (!personalBaseline) {
      ui.setPostureStatus(
        'CALIBRATION_REQUIRED',
        'Please calibrate your normal posture before monitoring deviations.'
      );
    } else {
      ui.setPostureStatus('NORMAL', 'Monitoring active — evaluating posture against personal baseline.');
    }

    // 5. Start real-time detection loop
    runDetectionLoop();
  } catch (err) {
    console.error('Error starting monitoring:', err);
    stopMonitoring();
    ui.showError(err.message || 'An unexpected error occurred while starting monitoring.');
    ui.setStatus('Error', 'error', 'Monitoring failed to start');
  }
}

/**
 * Persists an unsaved session cleanly at most once.
 * Uses sendBeacon (with keepalive fetch fallback) during page unload to minimize data loss.
 * @param {{ unloading?: boolean }} [options]
 */
function persistActiveSessionOnce({ unloading = false } = {}) {
  if (!sessionStartedAt || sessionAlreadySaved) {
    return;
  }

  const startedAt = sessionStartedAt;
  const endedAt = new Date().toISOString();
  const payload = postureMonitor.getPersistencePayload(startedAt, endedAt);

  // Mark saved synchronously before network dispatch to prevent duplicate submissions
  sessionAlreadySaved = true;
  sessionStartedAt = null;

  const url = `${API_BASE_URL}/sessions`;
  const jsonBody = JSON.stringify(payload);

  if (unloading) {
    let beaconSent = false;
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      try {
        const blob = new Blob([jsonBody], { type: 'application/json' });
        beaconSent = navigator.sendBeacon(url, blob);
      } catch (err) {
        beaconSent = false;
      }
    }
    if (!beaconSent) {
      try {
        fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: jsonBody,
          keepalive: true
        }).catch(() => {});
      } catch (err) {
        // Ignore network errors during unload
      }
    }
    return;
  }

  if (insightsStatus) insightsStatus.textContent = 'Saving session to the backend…';
  fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: jsonBody
  }).then(async (response) => {
    if (!response.ok) throw new Error(`API returned ${response.status}`);
    const savedSession = await response.json();
    lastSavedSessionId = savedSession.id;
    if (insightsButton) insightsButton.disabled = !lastSavedSessionId;
    if (insightsStatus) insightsStatus.textContent = 'Session saved. Generate insights when ready.';
    console.info('Posture session saved to backend.', lastSavedSessionId);
    loadSessionHistory();
  }).catch((error) => {
    if (insightsStatus) insightsStatus.textContent = 'Could not save session. Start the backend and check MySQL, then try another session.';
    console.warn('Could not save session to backend. The session remains available in this page only.', error);
  });
}

/**
 * Stops real-time detection, closes camera stream, and preserves session events on page.
 * @param {{ unloading?: boolean }} [options]
 */
function stopMonitoring({ unloading = false } = {}) {
  isMonitoring = false;
  hasPersonDetected = false;

  // Cancel any active calibration
  if (calibrationSession.isActive) {
    calibrationSession.cancel();
    ui.showCalibrationBanner(false);
  }

  // Stop session in posture monitor (freezes sessionEndTime) and persist once
  postureMonitor.stopSession(performance.now());
  persistActiveSessionOnce({ unloading });

  if (sessionTimerInterval !== null) {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
  }

  if (animationFrameId !== null) {
    cancelAnimationFrame(animationFrameId);
    animationFrameId = null;
  }

  stopCamera(ui.webcam);
  visualizer.clear();
  ui.clearCurrentMetrics();
  ui.showVideoPreview(false);
  ui.showWarningAlert(false);

  // Stop smart break reminder and dismiss notifications
  breakReminder.stop();
  ui.showBreakReminder(false);
  audioAlert.stopBreakChime();

  // Preserve session data on page until next session starts
  ui.updateSessionStats(postureMonitor.getSessionStats());
  ui.renderEventsTable(postureMonitor.getRecentEvents());

  ui.setControlsState({
    isMonitoring: false,
    isInitializing: false,
    isCalibrating: false,
    hasBaseline: Boolean(personalBaseline),
    hasPersonDetected: false
  });
  ui.setStatus('Idle', 'idle', 'Monitoring stopped. Click "Start Monitoring" to begin a new session.');
  ui.setPostureStatus('IDLE', 'Monitoring stopped. Session statistics preserved.');
  lastVideoTime = -1;
}

/**
 * Continuous animation frame loop to detect pose landmarks, calculate deviations,
 * and evaluate temporal persistence.
 */
function runDetectionLoop() {
  if (!isMonitoring) return;

  if (ui.webcam.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
    if (ui.webcam.currentTime !== lastVideoTime) {
      lastVideoTime = ui.webcam.currentTime;

      if (ui.webcam.videoWidth && ui.webcam.videoHeight) {
        visualizer.resize(ui.webcam.videoWidth, ui.webcam.videoHeight);
      }

      try {
        const results = detectPose(ui.webcam, performance.now());

        if (results && results.landmarks && results.landmarks.length > 0) {
          const landmarks = results.landmarks[0];
          hasPersonDetected = true;
          visualizer.draw(results.landmarks);

          // Calculate raw posture measurements with aspect-ratio-corrected dimensions
          const dimensions = {
            width: ui.webcam.videoWidth || 640,
            height: ui.webcam.videoHeight || 480
          };
          const metrics = calculatePostureMetrics(landmarks, dimensions);

          // Feed samples if calibration is active
          if (calibrationSession.isActive) {
            calibrationSession.addSample(metrics);
          }

          // Calculate deviations against calibrated baseline
          const deviations = calculateAllDeviations(metrics, personalBaseline);
          ui.updateCurrentMetrics(metrics, deviations, metrics.statuses);

          if (!calibrationSession.isActive) {
            ui.setStatus('Active', 'active', 'Monitoring active: Person detected');
            ui.setControlsState({
              isMonitoring: true,
              isInitializing: false,
              isCalibrating: false,
              hasBaseline: Boolean(personalBaseline),
              hasPersonDetected: true
            });

            // Process temporal persistence and deviation events (Milestone 3)
            const evalResult = postureMonitor.processFrame(
              deviations,
              personalBaseline,
              performance.now()
            );

            ui.setPostureStatus(evalResult.postureStatus, evalResult.statusLabel);
            ui.showWarningAlert(
              evalResult.hasWarning,
              'Posture Deviation Detected',
              evalResult.warningMessage
            );
            ui.updateSessionStats(evalResult.stats);
            ui.renderEventsTable(evalResult.recentEvents);
          }
        } else {
          hasPersonDetected = false;
          visualizer.clear();
          ui.clearCurrentMetrics();
          ui.showWarningAlert(false);

          if (!calibrationSession.isActive) {
            ui.setStatus('Searching', 'warning', 'Monitoring active: No person detected');
            ui.setControlsState({
              isMonitoring: true,
              isInitializing: false,
              isCalibrating: false,
              hasBaseline: Boolean(personalBaseline),
              hasPersonDetected: false
            });

            if (!personalBaseline) {
              ui.setPostureStatus(
                'CALIBRATION_REQUIRED',
                'Please calibrate your normal posture before monitoring deviations.'
              );
            } else {
              ui.setPostureStatus('NORMAL', 'Searching for person in frame...');
            }
          }
        }
      } catch (inferenceError) {
        console.warn('Frame detection error:', inferenceError);
      }
    }
  }

  animationFrameId = requestAnimationFrame(runDetectionLoop);
}

/**
 * Starts the 5-second personalized posture calibration session.
 */
function handleStartCalibration() {
  if (!isMonitoring || !hasPersonDetected || calibrationSession.isActive) return;

  // Clear active deviation timers & warnings before recalibrating and pause break timer
  postureMonitor.resetAllMetricStates();
  breakReminder.pause();

  ui.clearError();
  ui.showWarningAlert(false);
  ui.showCalibrationBanner(true);
  ui.updateCalibrationProgress(5, 0);
  ui.setStatus('Active', 'active', 'Calibrating: Collecting normal posture baseline...');
  ui.setPostureStatus('MONITORING_DEVIATION', 'Calibrating normal posture...');
  ui.setControlsState({
    isMonitoring: true,
    isInitializing: false,
    isCalibrating: true,
    hasBaseline: Boolean(personalBaseline),
    hasPersonDetected: true
  });

  calibrationSession.start(
    // onProgress
    (remainingSec, percent) => {
      ui.updateCalibrationProgress(remainingSec, percent);
    },
    // onComplete
    (newBaseline) => {
      postureMonitor.resetAllMetricStates();
      ui.showWarningAlert(false);
      breakReminder.resume();
      personalBaseline = newBaseline;
      ui.showCalibrationBanner(false);
      ui.renderBaseline(personalBaseline);
      ui.setControlsState({
        isMonitoring: true,
        isInitializing: false,
        isCalibrating: false,
        hasBaseline: true,
        hasPersonDetected: true
      });
      ui.setStatus('Active', 'active', 'Calibration complete! Baseline saved.');
      ui.setPostureStatus('NORMAL', 'Monitoring active — baseline established.');
    },
    // onError
    (errorMsg) => {
      postureMonitor.resetAllMetricStates();
      breakReminder.resume();
      ui.showCalibrationBanner(false);
      ui.showError(errorMsg);
      ui.setControlsState({
        isMonitoring: true,
        isInitializing: false,
        isCalibrating: false,
        hasBaseline: Boolean(personalBaseline),
        hasPersonDetected: hasPersonDetected
      });
      ui.setStatus('Active', 'active', 'Calibration unsuccessful. Please try again.');
      if (!personalBaseline) {
        ui.setPostureStatus('CALIBRATION_REQUIRED', 'Please calibrate your normal posture.');
      }
    }
  );
}

/**
 * Resets personal calibration baseline from memory and localStorage.
 */
function handleResetCalibration() {
  if (calibrationSession.isActive) {
    calibrationSession.cancel();
    ui.showCalibrationBanner(false);
    breakReminder.resume();
  }

  removeStoredBaseline();
  personalBaseline = null;
  ui.renderBaseline(null);
  ui.showWarningAlert(false);

  postureMonitor.resetAllMetricStates();

  // If currently monitoring, clear deviations display
  if (isMonitoring) {
    const current = {
      headNeckAngle: ui.currHeadNeck.textContent !== '--' ? parseFloat(ui.currHeadNeck.textContent) : null,
      torsoInclination: ui.currTorso.textContent !== '--' ? parseFloat(ui.currTorso.textContent) : null,
      shoulderAlignment: ui.currShoulder.textContent !== '--' ? parseFloat(ui.currShoulder.textContent) : null
    };
    ui.updateCurrentMetrics(current, null);
  }

  ui.setControlsState({
    isMonitoring,
    isInitializing: false,
    isCalibrating: false,
    hasBaseline: false,
    hasPersonDetected
  });

  ui.setStatus(
    isMonitoring ? 'Active' : 'Idle',
    isMonitoring ? 'active' : 'idle',
    'Personal baseline reset. You can calibrate again anytime.'
  );
  ui.setPostureStatus(
    'CALIBRATION_REQUIRED',
    'Please calibrate your normal posture before monitoring deviations.'
  );
}

// Attach Event Listeners
ui.startBtn.addEventListener('click', () => startMonitoring());
ui.stopBtn.addEventListener('click', () => stopMonitoring());
ui.calibrateBtn.addEventListener('click', handleStartCalibration);
ui.resetCalibrateBtn.addEventListener('click', handleResetCalibration);

// Smart Break Reminder Action Buttons
if (ui.breakTakeBtn) {
  ui.breakTakeBtn.addEventListener('click', () => {
    breakReminder.takeBreak();
  });
}
if (ui.breakSnoozeBtn) {
  ui.breakSnoozeBtn.addEventListener('click', () => {
    breakReminder.snooze();
  });
}
if (ui.breakDismissBtn) {
  ui.breakDismissBtn.addEventListener('click', () => {
    breakReminder.dismiss();
  });
}

// Safely handle tab visibility changes to avoid idle time drift
document.addEventListener('visibilitychange', () => {
  breakReminder.handleVisibilityChange(document.hidden);
});

// Warn user before leaving while a monitoring session is still active/unsaved
window.addEventListener('beforeunload', (event) => {
  if (isMonitoring && sessionStartedAt && !sessionAlreadySaved) {
    event.preventDefault();
    event.returnValue = '';
  }
});

// Reliably persist unsaved active session once via sendBeacon/keepalive when page unloads
window.addEventListener('pagehide', () => {
  if (isMonitoring || (sessionStartedAt && !sessionAlreadySaved)) {
    stopMonitoring({ unloading: true });
  }
});

/**
 * View navigation & Health-Tech Dashboard elements
 */
const VIEW_META = {
  dashboard: {
    title: 'Dashboard',
    subtitle: 'Posture Behaviour Monitor — Overview of your ergonomics and saved sessions'
  },
  monitoring: {
    title: 'Live Monitoring',
    subtitle: 'Real-time webcam pose detection, baseline calibration, and active alerts'
  },
  history: {
    title: 'Session History',
    subtitle: 'Search, filter, and inspect past posture sessions stored in MySQL'
  },
  insights: {
    title: 'AI Insights',
    subtitle: 'Risk assessment, head/neck analysis, and progress comparisons powered by Gemini AI'
  }
};

function switchView(viewName) {
  const target = VIEW_META[viewName] ? viewName : 'dashboard';
  document.querySelectorAll('.view-section').forEach((sec) => {
    const active = sec.getAttribute('data-view') === target;
    sec.classList.toggle('active', active);
    sec.classList.toggle('hidden', !active);
  });
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-nav') === target);
  });
  const titleEl = document.getElementById('pageTitle');
  const subEl = document.getElementById('pageSubtitle');
  if (titleEl) titleEl.textContent = VIEW_META[target].title;
  if (subEl) subEl.textContent = VIEW_META[target].subtitle;

  // Close mobile sidebar drawer after selecting a view
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebarBackdrop')?.classList.add('hidden');
}

function setBackendStatus(online) {
  const pill = document.getElementById('backendStatusPill');
  if (!pill) return;
  pill.classList.remove('online', 'offline');
  if (online === true) {
    pill.textContent = 'API: Connected';
    pill.classList.add('online');
  } else if (online === false) {
    pill.textContent = 'API: Offline';
    pill.classList.add('offline');
  } else {
    pill.textContent = 'API: Checking…';
  }
}

function updateDashboard(sessions) {
  const kpis = computeDashboardMetrics(sessions);
  const elTotal = document.getElementById('dashTotalSessions');
  const elClean = document.getElementById('dashCleanSessions');
  const elAvg = document.getElementById('dashAvgDuration');
  const elAlerts = document.getElementById('dashTotalAlerts');
  const elEvents = document.getElementById('dashTotalEvents');
  const elRisk = document.getElementById('dashLatestRisk');
  const elLatestMeta = document.getElementById('dashLatestSessionMeta');

  if (elTotal) elTotal.textContent = String(kpis.totalSessions);
  if (elClean) elClean.textContent = `${kpis.cleanSessions} deviation-free`;
  if (elAvg) elAvg.textContent = `${kpis.avgDurationMinutes.toFixed(1)} min`;
  if (elAlerts) elAlerts.textContent = String(kpis.totalAlerts);
  if (elEvents) elEvents.textContent = `${kpis.totalEvents} sustained event${kpis.totalEvents === 1 ? '' : 's'}`;
  if (elRisk) elRisk.textContent = kpis.latestRisk || '--';
  if (elLatestMeta) {
    elLatestMeta.textContent = kpis.latestSessionId ? `From Session #${kpis.latestSessionId}` : 'No sessions saved yet';
  }

  renderTrendChart(document.getElementById('trendChartContainer'), sessions);
  renderMetricBreakdownChart(document.getElementById('metricBreakdownContainer'), computeMetricBreakdown(sessions));
  renderWindowAnalytics(sessions);
  renderDashboardRecentTable(sessions);
}

function renderWindowAnalytics(sessions) {
  const { weekly, monthly } = computeTimeWindowAnalytics(sessions);
  const setText = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setText('weeklySessionsBadge', `${weekly.sessions} session${weekly.sessions === 1 ? '' : 's'}`);
  setText('weeklyDuration', `${weekly.durationMinutes.toFixed(1)} min`);
  setText('weeklyAvgAlerts', weekly.sessions > 0 ? weekly.avgAlertsPerSession.toFixed(1) : '--');
  setText('weeklyCleanRate', weekly.sessions > 0 ? `${weekly.cleanRatePercent}%` : '--');

  setText('monthlySessionsBadge', `${monthly.sessions} session${monthly.sessions === 1 ? '' : 's'}`);
  setText('monthlyDuration', `${monthly.durationMinutes.toFixed(1)} min`);
  setText('monthlyAvgAlerts', monthly.sessions > 0 ? monthly.avgAlertsPerSession.toFixed(1) : '--');
  setText('monthlyCleanRate', monthly.sessions > 0 ? `${monthly.cleanRatePercent}%` : '--');
}

function renderDashboardRecentTable(sessions) {
  const tbody = document.getElementById('dashRecentTableBody');
  if (!tbody) return;
  tbody.replaceChildren();

  if (!Array.isArray(sessions) || sessions.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 7;
    td.className = 'empty-events-cell';
    td.textContent = 'No saved sessions yet. Start a live monitoring session to begin tracking.';
    tr.appendChild(td);
    tbody.appendChild(tr);
    return;
  }

  const latest5 = filterAndSortSessions(sessions, { sort: 'newest' }).slice(0, 5);
  for (const s of latest5) {
    const tr = document.createElement('tr');
    const risk = classifySessionRisk(s);
    const mins = Math.floor((s.durationSeconds || 0) / 60);
    const secs = (s.durationSeconds || 0) % 60;

    const tdId = document.createElement('td');
    tdId.textContent = `#${s.id}`;

    const tdDate = document.createElement('td');
    tdDate.textContent = s.startedAt ? new Date(s.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '--';

    const tdDur = document.createElement('td');
    tdDur.textContent = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

    const tdAlerts = document.createElement('td');
    tdAlerts.textContent = String(s.totalAlerts ?? 0);

    const tdEvents = document.createElement('td');
    tdEvents.textContent = String(s.totalEvents ?? 0);

    const tdRisk = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = `risk-pill risk-${risk.toLowerCase()}`;
    pill.textContent = risk;
    tdRisk.appendChild(pill);

    const tdAct = document.createElement('td');
    const btn = document.createElement('button');
    btn.className = 'btn btn-outline btn-sm';
    btn.type = 'button';
    btn.textContent = 'Analyze';
    btn.addEventListener('click', () => {
      switchView('insights');
      const sel = document.getElementById('aiSessionSelect');
      if (sel) sel.value = String(s.id);
      loadAiInsightsCenter(s.id);
    });
    tdAct.appendChild(btn);

    tr.append(tdId, tdDate, tdDur, tdAlerts, tdEvents, tdRisk, tdAct);
    tbody.appendChild(tr);
  }
}

let historyCurrentPage = 1;
const HISTORY_PAGE_SIZE = 10;

function applyHistoryFilters(resetPage = false) {
  if (resetPage) historyCurrentPage = 1;
  const search = document.getElementById('historySearchInput')?.value || '';
  const risk = document.getElementById('historyRiskFilter')?.value || 'ALL';
  const sort = document.getElementById('historySortSelect')?.value || 'newest';
  const filtered = filterAndSortSessions(cachedSessions, { search, risk, sort });
  const pageData = paginateItems(filtered, historyCurrentPage, HISTORY_PAGE_SIZE);
  historyCurrentPage = pageData.currentPage;

  ui.renderHistoryTable(pageData.items, handleSelectHistoricalSession);

  const infoEl = document.getElementById('historyPageInfo');
  const prevBtn = document.getElementById('historyPrevBtn');
  const nextBtn = document.getElementById('historyNextBtn');
  if (infoEl) {
    infoEl.textContent = `Page ${pageData.currentPage} of ${pageData.totalPages} (${pageData.totalItems} session${pageData.totalItems === 1 ? '' : 's'})`;
  }
  if (prevBtn) prevBtn.disabled = !pageData.hasPrev;
  if (nextBtn) nextBtn.disabled = !pageData.hasNext;
}

function populateAiSessionSelector(sessions) {
  const sel = document.getElementById('aiSessionSelect');
  const btn = document.getElementById('aiAnalyzeBtn');
  if (!sel || !btn) return;
  const previousValue = sel.value;
  sel.replaceChildren();

  if (!Array.isArray(sessions) || sessions.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'No saved sessions available';
    sel.appendChild(opt);
    btn.disabled = true;
    return;
  }

  const ordered = filterAndSortSessions(sessions, { sort: 'newest' });
  for (const s of ordered) {
    const opt = document.createElement('option');
    opt.value = String(s.id);
    const risk = classifySessionRisk(s);
    const dt = s.startedAt ? new Date(s.startedAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    opt.textContent = `Session #${s.id} — ${dt} (${s.totalEvents ?? 0} events, ${risk} Risk)`;
    sel.appendChild(opt);
  }

  if (previousValue && ordered.some((s) => String(s.id) === previousValue)) {
    sel.value = previousValue;
  }
  btn.disabled = !sel.value;
}

async function loadAiInsightsCenter(sessionId) {
  const id = sessionId || document.getElementById('aiSessionSelect')?.value;
  if (!id) return;

  const btn = document.getElementById('aiAnalyzeBtn');
  const statusEl = document.getElementById('aiCenterStatus');
  const emptyEl = document.getElementById('aiCenterEmpty');
  const resultsEl = document.getElementById('aiCenterResults');

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Analyzing…';
  }
  if (statusEl) statusEl.textContent = `Analyzing Session #${id} with backend & Gemini AI…`;

  try {
    const response = await fetch(`${API_BASE_URL}/sessions/${id}/insights`);
    if (!response.ok) throw new Error(`API returned ${response.status}`);
    const data = await response.json();

    const providerStr = String(data.provider || 'rule-based');
    const isGemini = providerStr.toLowerCase().includes('gemini');
    const banner = document.getElementById('aiCenterProviderBanner');
    if (banner) banner.classList.toggle('is-fallback', !isGemini);

    const provEl = document.getElementById('aiCenterProvider');
    if (provEl) provEl.textContent = providerStr;

    const risk = String(data.riskLevel || 'Low');
    const riskPill = document.getElementById('aiCenterRiskPill');
    if (riskPill) {
      riskPill.className = `risk-pill risk-${risk.toLowerCase()}`;
      riskPill.textContent = `${risk} Risk`;
    }

    const riskReasonEl = document.getElementById('aiCenterRiskReason');
    if (riskReasonEl) riskReasonEl.textContent = data.riskReasoning || `Assessed as ${risk} risk from ${data.deviationEvents ?? 0} event(s).`;

    const repEl = document.getElementById('aiCenterRepeated');
    if (repEl) repEl.textContent = data.repeatedDeviations || 'No repeated deviation summary returned.';

    const hnEl = document.getElementById('aiCenterHeadNeck');
    if (hnEl) hnEl.textContent = data.headNeckAnalysis || 'No Head / Neck angle pattern data available.';

    const compEl = document.getElementById('aiCenterComparison');
    if (compEl) compEl.textContent = data.comparison?.summaryText || 'No earlier saved session exists for comparison.';

    const progBadge = document.getElementById('aiCenterProgressBadge');
    const progText = document.getElementById('aiCenterProgressText');
    if (progBadge) progBadge.textContent = data.progressTracking?.trendStatus || 'Insufficient data';
    if (progText) progText.textContent = data.progressTracking?.summaryText || 'Complete additional sessions to track progress over time.';

    ui.renderInsightSummary(document.getElementById('aiCenterSummary'), data.summary);
    ui.renderInsightRecommendation(document.getElementById('aiCenterRecommendation'), data.recommendation);

    const noteEl = document.getElementById('aiCenterNote');
    if (noteEl) noteEl.textContent = data.note || data.method || 'Not a medical assessment.';

    emptyEl?.classList.add('hidden');
    resultsEl?.classList.remove('hidden');
    if (statusEl) {
      statusEl.textContent = isGemini
        ? (data.cached ? 'Gemini-generated insights loaded (cached).' : 'Gemini-generated insights loaded.')
        : 'Rule-based fallback shown (Gemini unavailable or not configured).';
    }
  } catch (err) {
    console.error('Could not load AI Insights Center data:', err);
    if (statusEl) statusEl.textContent = 'Unable to load insights. Verify Spring Boot & MySQL are running.';
  } finally {
    if (btn) {
      btn.disabled = !document.getElementById('aiSessionSelect')?.value;
      btn.textContent = 'Analyze Selected Session';
    }
  }
}

/**
 * Loads session history from GET /api/sessions and updates all views.
 */
async function loadSessionHistory() {
  ui.setHistoryLoading(true);
  try {
    const response = await fetch(`${API_BASE_URL}/sessions`);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const sessions = await response.json();
    cachedSessions = Array.isArray(sessions) ? sessions : [];
    setBackendStatus(true);
    updateDashboard(cachedSessions);
    applyHistoryFilters();
    populateAiSessionSelector(cachedSessions);
    ui.setHistoryError(null);
  } catch (err) {
    console.warn('Could not load session history:', err);
    setBackendStatus(false);
    updateDashboard([]);
    populateAiSessionSelector([]);
    ui.setHistoryError('Could not connect to backend API. Start Spring Boot and MySQL to view saved history.');
  } finally {
    ui.setHistoryLoading(false);
  }
}

/**
 * Handles selection of a historical session to view its details.
 * @param {number} sessionId
 */
async function handleSelectHistoricalSession(sessionId) {
  let session = cachedSessions.find((s) => s.id === sessionId);
  if (!session) {
    try {
      const response = await fetch(`${API_BASE_URL}/sessions/${sessionId}`);
      if (response.ok) {
        session = await response.json();
      }
    } catch (err) {
      console.warn('Error fetching session detail:', err);
    }
  }

  if (session) {
    ui.showHistoryDetail(session);
  }
}

// Session History Event Listeners
if (ui.refreshHistoryBtn) {
  ui.refreshHistoryBtn.addEventListener('click', () => {
    loadSessionHistory();
  });
}

if (ui.closeHistoryDetailBtn) {
  ui.closeHistoryDetailBtn.addEventListener('click', () => {
    ui.hideHistoryDetail();
  });
}

if (ui.hdFetchInsightsBtn) {
  ui.hdFetchInsightsBtn.addEventListener('click', async () => {
    const sessionId = ui.hdFetchInsightsBtn.getAttribute('data-session-id');
    if (!sessionId) return;

    ui.hdFetchInsightsBtn.disabled = true;
    ui.hdFetchInsightsBtn.textContent = 'Generating insights…';
    if (ui.hdInsightsStatus) ui.hdInsightsStatus.textContent = 'Analyzing historical session…';

    try {
      const response = await fetch(`${API_BASE_URL}/sessions/${sessionId}/insights`);
      if (!response.ok) throw new Error(`API returned ${response.status}`);
      const data = await response.json();
      ui.renderHistoryInsights(data);
      if (ui.hdInsightsStatus) ui.hdInsightsStatus.textContent = 'Insights loaded.';
    } catch (error) {
      if (ui.hdInsightsStatus) ui.hdInsightsStatus.textContent = 'Unable to generate insights. Check Spring Boot service.';
      console.error('Could not generate historical posture insights:', error);
    } finally {
      ui.hdFetchInsightsBtn.disabled = false;
      ui.hdFetchInsightsBtn.textContent = 'Load AI Posture Insights';
    }
  });
}

if (insightsButton) {
  insightsButton.addEventListener('click', async () => {
    if (!lastSavedSessionId) return;
    const panel = document.getElementById('insightsPanel');
    insightsButton.disabled = true;
    insightsButton.textContent = 'Generating insights…';
    if (insightsStatus) insightsStatus.textContent = 'Analyzing saved session data…';
    try {
      const response = await fetch(`${API_BASE_URL}/sessions/${lastSavedSessionId}/insights`);
      if (!response.ok) throw new Error(`API returned ${response.status}`);
      const data = await response.json();
      document.getElementById('insightsRisk').textContent = data.riskLevel || 'Unavailable';
      document.getElementById('insightsDuration').textContent = `${data.durationMinutes ?? 0} min`;
      document.getElementById('insightsEvents').textContent = data.deviationEvents ?? 0;
      ui.renderInsightSummary(document.getElementById('insightsSummary'), data.summary);
      ui.renderInsightRecommendation(document.getElementById('insightsRecommendation'), data.recommendation);
      document.getElementById('insightsProvider').textContent = data.provider || 'Rule-based';
      document.getElementById('insightsNote').textContent = data.note || data.method || 'Not a medical assessment.';
      panel.hidden = false;
      if (insightsStatus) insightsStatus.textContent = 'Insights ready.';
    } catch (error) {
      if (insightsStatus) insightsStatus.textContent = 'Unable to generate insights. Check that Spring Boot and MySQL are running.';
      console.error('Could not generate posture insights:', error);
    } finally {
      insightsButton.disabled = !lastSavedSessionId;
      insightsButton.textContent = 'Generate AI Posture Insights';
    }
  });
}

// Sidebar Navigation & Quick Action Listeners
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav')));
});
document.getElementById('quickStartMonitoringBtn')?.addEventListener('click', () => switchView('monitoring'));
document.getElementById('dashViewHistoryBtn')?.addEventListener('click', () => switchView('history'));
document.getElementById('mobileMenuBtn')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.toggle('open');
  document.getElementById('sidebarBackdrop')?.classList.toggle('hidden');
});
document.getElementById('sidebarBackdrop')?.addEventListener('click', () => {
  document.getElementById('sidebar')?.classList.remove('open');
  document.getElementById('sidebarBackdrop')?.classList.add('hidden');
});

// History Search / Filter / Sort / Pagination Listeners
document.getElementById('historySearchInput')?.addEventListener('input', () => applyHistoryFilters(true));
document.getElementById('historyRiskFilter')?.addEventListener('change', () => applyHistoryFilters(true));
document.getElementById('historySortSelect')?.addEventListener('change', () => applyHistoryFilters(true));
document.getElementById('historyPrevBtn')?.addEventListener('click', () => {
  historyCurrentPage = Math.max(1, historyCurrentPage - 1);
  applyHistoryFilters(false);
});
document.getElementById('historyNextBtn')?.addEventListener('click', () => {
  historyCurrentPage += 1;
  applyHistoryFilters(false);
});

// AI Insights Center Listeners
document.getElementById('aiSessionSelect')?.addEventListener('change', (e) => {
  const btn = document.getElementById('aiAnalyzeBtn');
  if (btn) btn.disabled = !e.target.value;
});
document.getElementById('aiAnalyzeBtn')?.addEventListener('click', () => loadAiInsightsCenter());

// Initialize on page load
initApp();
