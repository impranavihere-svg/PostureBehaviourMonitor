/**
 * UI controller module for updating status badges, controls, error alerts,
 * video display states, calibration progress, posture metrics,
 * warning overlay, session statistics, and event log table.
 */

export class UIController {
  constructor() {
    // Action Buttons
    this.startBtn = document.getElementById('startBtn');
    this.stopBtn = document.getElementById('stopBtn');
    this.calibrateBtn = document.getElementById('calibrateBtn');
    this.resetCalibrateBtn = document.getElementById('resetCalibrateBtn');

    // System Status & Alerts
    this.statusBadge = document.getElementById('statusBadge');
    this.statusMessage = document.getElementById('statusMessage');
    this.errorAlert = document.getElementById('errorAlert');
    this.errorMessage = document.getElementById('errorMessage');

    // Posture Status (Milestone 3)
    this.postureBadge = document.getElementById('postureBadge');
    this.postureMessage = document.getElementById('postureMessage');

    // Warning Banner (Milestone 3)
    this.warningAlert = document.getElementById('warningAlert');
    this.warningTitle = document.getElementById('warningTitle');
    this.warningMessage = document.getElementById('warningMessage');

    // Calibration Banner
    this.calibrationBanner = document.getElementById('calibrationBanner');
    this.calibrationProgressBar = document.getElementById('calibrationProgressBar');
    this.calibrationCountdown = document.getElementById('calibrationCountdown');

    // Break Reminder Banner
    this.breakReminderAlert = document.getElementById('breakReminderAlert');
    this.breakReminderTitle = document.getElementById('breakReminderTitle');
    this.breakReminderMessage = document.getElementById('breakReminderMessage');
    this.breakTakeBtn = document.getElementById('breakTakeBtn');
    this.breakSnoozeBtn = document.getElementById('breakSnoozeBtn');
    this.breakDismissBtn = document.getElementById('breakDismissBtn');

    // Metrics Elements
    this.baselineTimestamp = document.getElementById('baselineTimestamp');

    this.currHeadNeck = document.getElementById('currHeadNeck');
    this.baseHeadNeck = document.getElementById('baseHeadNeck');
    this.devHeadNeck = document.getElementById('devHeadNeck');

    this.currTorso = document.getElementById('currTorso');
    this.baseTorso = document.getElementById('baseTorso');
    this.devTorso = document.getElementById('devTorso');

    this.currShoulder = document.getElementById('currShoulder');
    this.baseShoulder = document.getElementById('baseShoulder');
    this.devShoulder = document.getElementById('devShoulder');

    // Session Statistics (Milestone 3)
    this.statAlerts = document.getElementById('statAlerts');
    this.statEvents = document.getElementById('statEvents');
    this.statLongest = document.getElementById('statLongest');
    this.statDuration = document.getElementById('statDuration');

    // Event Table Body (Milestone 3)
    this.eventsTableBody = document.getElementById('eventsTableBody');

    // Video Elements
    this.cameraPlaceholder = document.getElementById('cameraPlaceholder');
    this.webcam = document.getElementById('webcam');
    this.outputCanvas = document.getElementById('outputCanvas');

    // Session History Elements (Phase 6)
    this.sessionHistorySection = document.getElementById('sessionHistorySection');
    this.refreshHistoryBtn = document.getElementById('refreshHistoryBtn');
    this.historyLoading = document.getElementById('historyLoading');
    this.historyError = document.getElementById('historyError');
    this.historyErrorMsg = document.getElementById('historyErrorMsg');
    this.historyTableBody = document.getElementById('historyTableBody');
    this.historyDetailCard = document.getElementById('historyDetailCard');
    this.closeHistoryDetailBtn = document.getElementById('closeHistoryDetailBtn');
    this.historyDetailTitle = document.getElementById('historyDetailTitle');
    this.hdStarted = document.getElementById('hdStarted');
    this.hdEnded = document.getElementById('hdEnded');
    this.hdDuration = document.getElementById('hdDuration');
    this.hdAlerts = document.getElementById('hdAlerts');
    this.hdEventsCount = document.getElementById('hdEventsCount');
    this.hdLongest = document.getElementById('hdLongest');
    this.hdEventsTableBody = document.getElementById('hdEventsTableBody');
    this.hdFetchInsightsBtn = document.getElementById('hdFetchInsightsBtn');
    this.hdInsightsStatus = document.getElementById('hdInsightsStatus');
    this.hdInsightsPanel = document.getElementById('hdInsightsPanel');
    this.hdInsightsProvider = document.getElementById('hdInsightsProvider');
    this.hdInsightsRisk = document.getElementById('hdInsightsRisk');
    this.hdInsightsDuration = document.getElementById('hdInsightsDuration');
    this.hdInsightsEvents = document.getElementById('hdInsightsEvents');
    this.hdInsightsSummary = document.getElementById('hdInsightsSummary');
    this.hdInsightsRecommendation = document.getElementById('hdInsightsRecommendation');
    this.hdInsightsNote = document.getElementById('hdInsightsNote');
  }

  /**
   * Formats an angle value in degrees or returns fallback '--'.
   * @param {number|null} value
   * @returns {string}
   */
  formatDegree(value) {
    if (value === null || typeof value !== 'number' || isNaN(value)) {
      return '--';
    }
    return `${value.toFixed(1)}°`;
  }

  /**
   * Updates disabled states for action buttons.
   * @param {{ isMonitoring: boolean, isInitializing: boolean, isCalibrating: boolean, hasBaseline: boolean, hasPersonDetected: boolean }} state
   */
  setControlsState({ isMonitoring, isInitializing, isCalibrating = false, hasBaseline = false, hasPersonDetected = false }) {
    if (isInitializing) {
      this.startBtn.disabled = true;
      this.stopBtn.disabled = true;
      this.calibrateBtn.disabled = true;
      this.resetCalibrateBtn.disabled = true;
    } else if (isCalibrating) {
      this.startBtn.disabled = true;
      this.stopBtn.disabled = true;
      this.calibrateBtn.disabled = true;
      this.resetCalibrateBtn.disabled = true;
    } else if (isMonitoring) {
      this.startBtn.disabled = true;
      this.stopBtn.disabled = false;
      this.calibrateBtn.disabled = !hasPersonDetected;
      this.resetCalibrateBtn.disabled = !hasBaseline;
    } else {
      this.startBtn.disabled = false;
      this.stopBtn.disabled = true;
      this.calibrateBtn.disabled = true;
      this.resetCalibrateBtn.disabled = !hasBaseline;
    }
  }

  /**
   * Updates system camera/hardware status.
   * @param {string} badgeText
   * @param {'idle' | 'initializing' | 'active' | 'warning' | 'error'} type
   * @param {string} message
   */
  setStatus(badgeText, type, message) {
    this.statusBadge.textContent = badgeText;
    this.statusBadge.className = `status-badge status-${type}`;
    this.statusMessage.textContent = message;
  }

  /**
   * Updates posture evaluation status badge and description (Milestone 3).
   * @param {'NORMAL' | 'MONITORING_DEVIATION' | 'SUSTAINED_DEVIATION' | 'CALIBRATION_REQUIRED' | 'IDLE'} status
   * @param {string} message
   */
  setPostureStatus(status, message) {
    switch (status) {
      case 'NORMAL':
        this.postureBadge.textContent = 'Normal';
        this.postureBadge.className = 'posture-badge posture-normal';
        this.postureMessage.textContent = message || 'Posture is within calibrated baseline limits.';
        break;
      case 'MONITORING_DEVIATION':
        this.postureBadge.textContent = 'Monitoring';
        this.postureBadge.className = 'posture-badge posture-monitoring';
        this.postureMessage.textContent = message || 'Deviation observed — evaluating persistence...';
        break;
      case 'SUSTAINED_DEVIATION':
        this.postureBadge.textContent = 'Sustained Deviation';
        this.postureBadge.className = 'posture-badge posture-sustained';
        this.postureMessage.textContent = message || 'Sustained posture deviation detected.';
        break;
      case 'CALIBRATION_REQUIRED':
        this.postureBadge.textContent = 'Calibration Required';
        this.postureBadge.className = 'posture-badge posture-calibration';
        this.postureMessage.textContent = message || 'Please calibrate your normal posture before monitoring deviations.';
        break;
      case 'IDLE':
      default:
        this.postureBadge.textContent = 'Posture';
        this.postureBadge.className = 'posture-badge posture-idle';
        this.postureMessage.textContent = message || 'Not monitoring';
        break;
    }
  }

  /**
   * Shows or hides the prominent warning alert banner.
   * @param {boolean} show
   * @param {string} [title]
   * @param {string} [message]
   */
  showWarningAlert(show, title = 'Posture Deviation Detected', message = '') {
    if (show) {
      this.warningTitle.textContent = title;
      this.warningMessage.textContent = message;
      this.warningAlert.classList.remove('hidden');
    } else {
      this.warningAlert.classList.add('hidden');
    }
  }

  /**
   * Shows or hides the smart break reminder notification banner.
   * @param {boolean} show
   * @param {string} [title]
   * @param {string} [message]
   */
  showBreakReminder(show, title = 'Time for a Healthy Break!', message = '') {
    if (!this.breakReminderAlert) return;
    if (show) {
      if (this.breakReminderTitle && title) {
        this.breakReminderTitle.textContent = title;
      }
      if (this.breakReminderMessage && message) {
        this.breakReminderMessage.textContent = message;
      }
      this.breakReminderAlert.classList.remove('hidden');
    } else {
      this.breakReminderAlert.classList.add('hidden');
    }
  }

  /**
   * Updates numerical session statistics.
   * @param {{ totalAlerts: number, totalEvents: number, longestSustainedStr: string, sessionDurationStr: string }} stats
   */
  updateSessionStats(stats) {
    if (!stats) return;
    this.statAlerts.textContent = stats.totalAlerts ?? 0;
    this.statEvents.textContent = stats.totalEvents ?? 0;
    this.statLongest.textContent = stats.longestSustainedStr ?? '--';
    this.statDuration.textContent = stats.sessionDurationStr ?? '00:00';
  }

  /**
   * Renders recent sustained posture events in the session table using safe DOM methods.
   * @param {Array<{ timeStr: string, measurement: string, peakDeviation: number, durationMs: number, type: string }>} events
   */
  renderEventsTable(events) {
    if (!this.eventsTableBody) return;
    this.eventsTableBody.replaceChildren();

    if (!events || events.length === 0) {
      const emptyTr = document.createElement('tr');
      emptyTr.id = 'emptyEventsRow';
      const emptyTd = document.createElement('td');
      emptyTd.colSpan = 5;
      emptyTd.className = 'empty-events-cell';
      emptyTd.textContent = 'No sustained posture events in this session.';
      emptyTr.appendChild(emptyTd);
      this.eventsTableBody.appendChild(emptyTr);
      return;
    }

    for (const evt of events) {
      const durationSec = Math.round((evt?.durationMs || 0) / 1000);
      const tr = createSafeEventRow({
        time: evt?.timeStr || '--',
        measurement: evt?.measurement || '--',
        peakDeviation: evt?.peakDeviation,
        durationSeconds: durationSec,
        type: evt?.type || 'Sustained',
        typeFirst: false
      });
      this.eventsTableBody.appendChild(tr);
    }
  }

  /**
   * Displays an error alert box.
   * @param {string} message
   */
  showError(message) {
    this.errorMessage.textContent = message;
    this.errorAlert.classList.remove('hidden');
  }

  /**
   * Clears and hides the error alert.
   */
  clearError() {
    this.errorMessage.textContent = '';
    this.errorAlert.classList.add('hidden');
  }

  /**
   * Shows or hides the active webcam and canvas preview elements.
   * @param {boolean} show
   */
  showVideoPreview(show) {
    if (show) {
      this.cameraPlaceholder.style.display = 'none';
      this.webcam.style.display = 'block';
      this.outputCanvas.style.display = 'block';
    } else {
      this.cameraPlaceholder.style.display = 'flex';
      this.webcam.style.display = 'none';
      this.outputCanvas.style.display = 'none';
    }
  }

  /**
   * Toggles the calibration progress banner.
   * @param {boolean} show
   */
  showCalibrationBanner(show) {
    if (show) {
      this.calibrationBanner.classList.remove('hidden');
    } else {
      this.calibrationBanner.classList.add('hidden');
    }
  }

  /**
   * Updates the progress bar and countdown text during calibration.
   * @param {number} remainingSec
   * @param {number} percent
   */
  updateCalibrationProgress(remainingSec, percent) {
    this.calibrationProgressBar.style.width = `${percent}%`;
    this.calibrationCountdown.textContent = `${remainingSec}s`;
  }

  /**
   * Updates real-time current posture measurements and calculated deviations,
   * taking into account landmark visibility and desk occlusion statuses.
   * @param {{ headNeckAngle: number|null, torsoInclination: number|null, shoulderAlignment: number|null }} current
   * @param {{ headNeckAngle: number|null, torsoInclination: number|null, shoulderAlignment: number|null }} deviations
   * @param {{ headNeck?: string, torso?: string, shoulderAlignment?: string }|null} [statuses]
   */
  updateCurrentMetrics(current, deviations, statuses = null) {
    if (statuses?.headNeck === 'LOW_CONFIDENCE') {
      this.currHeadNeck.textContent = 'Low Visibility';
    } else {
      this.currHeadNeck.textContent = this.formatDegree(current?.headNeckAngle);
    }
    this.devHeadNeck.textContent = this.formatDegree(deviations?.headNeckAngle);

    if (statuses?.torso === 'DESK_OCCLUDED') {
      this.currTorso.textContent = 'Desk Occluded';
      this.devTorso.textContent = '--';
    } else if (statuses?.torso === 'LOW_CONFIDENCE') {
      this.currTorso.textContent = 'Low Visibility';
      this.devTorso.textContent = '--';
    } else {
      this.currTorso.textContent = this.formatDegree(current?.torsoInclination);
      this.devTorso.textContent = this.formatDegree(deviations?.torsoInclination);
    }

    if (statuses?.shoulderAlignment === 'LOW_CONFIDENCE') {
      this.currShoulder.textContent = 'Low Visibility';
    } else {
      this.currShoulder.textContent = this.formatDegree(current?.shoulderAlignment);
    }
    this.devShoulder.textContent = this.formatDegree(deviations?.shoulderAlignment);
  }

  /**
   * Clears current and deviation metrics display.
   */
  clearCurrentMetrics() {
    this.currHeadNeck.textContent = '--';
    this.devHeadNeck.textContent = '--';
    this.currTorso.textContent = '--';
    this.devTorso.textContent = '--';
    this.currShoulder.textContent = '--';
    this.devShoulder.textContent = '--';
  }

  /**
   * Renders the calibrated personal baseline values.
   * @param {{ headNeckAngle: number|null, torsoInclination: number|null, shoulderAlignment: number|null, calibratedAt?: string } | null} baseline
   */
  renderBaseline(baseline) {
    if (baseline) {
      this.baseHeadNeck.textContent = this.formatDegree(baseline.headNeckAngle);
      this.baseTorso.textContent = this.formatDegree(baseline.torsoInclination);
      this.baseShoulder.textContent = this.formatDegree(baseline.shoulderAlignment);

      if (baseline.calibratedAt) {
        const timeStr = new Date(baseline.calibratedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        this.baselineTimestamp.textContent = `Baseline: Calibrated at ${timeStr}`;
      } else {
        this.baselineTimestamp.textContent = 'Baseline: Calibrated';
      }
    } else {
      this.baseHeadNeck.textContent = '--';
      this.baseTorso.textContent = '--';
      this.baseShoulder.textContent = '--';
      this.baselineTimestamp.textContent = 'Baseline: Not calibrated';
    }
  }

  /**
   * Toggles session history loading indicator.
   * @param {boolean} isLoading
   */
  setHistoryLoading(isLoading) {
    if (!this.historyLoading) return;
    if (isLoading) {
      this.historyLoading.classList.remove('hidden');
      if (this.historyError) this.historyError.classList.add('hidden');
    } else {
      this.historyLoading.classList.add('hidden');
    }
  }

  /**
   * Displays an error alert for session history operations.
   * @param {string|null} message
   */
  setHistoryError(message) {
    if (!this.historyError) return;
    if (message) {
      if (this.historyErrorMsg) this.historyErrorMsg.textContent = message;
      this.historyError.classList.remove('hidden');
      if (this.historyLoading) this.historyLoading.classList.add('hidden');
    } else {
      this.historyError.classList.add('hidden');
    }
  }

  /**
   * Renders the list of historical sessions retrieved from GET /api/sessions using safe DOM methods.
   * @param {Array<object>} sessions
   * @param {(sessionId: number) => void} onSelectSession
   */
  renderHistoryTable(sessions, onSelectSession) {
    if (!this.historyTableBody) return;
    this.historyTableBody.replaceChildren();

    if (!sessions || sessions.length === 0) {
      const emptyTr = document.createElement('tr');
      const emptyTd = document.createElement('td');
      emptyTd.colSpan = 7;
      emptyTd.className = 'empty-events-cell';
      emptyTd.textContent = 'No saved sessions found in database. Complete a monitoring session to save one.';
      emptyTr.appendChild(emptyTd);
      this.historyTableBody.appendChild(emptyTr);
      return;
    }

    sessions.forEach((s, index) => {
      const dateStr = s.startedAt
        ? new Date(s.startedAt).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit'
          })
        : '--';

      const mins = Math.floor((s.durationSeconds || 0) / 60);
      const secs = (s.durationSeconds || 0) % 60;
      const durationStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
      const longestStr = s.longestSustainedSeconds ? `${Number(s.longestSustainedSeconds).toFixed(1)}s` : '--';

      const tr = document.createElement('tr');

      const tdId = document.createElement('td');
      tdId.textContent = `#${s.id || index + 1}`;

      const tdDate = document.createElement('td');
      tdDate.textContent = dateStr;

      const tdDur = document.createElement('td');
      tdDur.textContent = durationStr;

      const tdAlerts = document.createElement('td');
      const alertBadge = document.createElement('span');
      alertBadge.className = 'stat-badge';
      alertBadge.textContent = String(s.totalAlerts ?? 0);
      tdAlerts.appendChild(alertBadge);

      const tdEvents = document.createElement('td');
      const strongEvents = document.createElement('strong');
      strongEvents.textContent = String(s.totalEvents ?? (s.events ? s.events.length : 0));
      tdEvents.appendChild(strongEvents);

      const tdLongest = document.createElement('td');
      tdLongest.textContent = longestStr;

      const tdAction = document.createElement('td');
      const btn = document.createElement('button');
      btn.className = 'btn btn-outline btn-sm history-view-btn';
      btn.type = 'button';
      btn.setAttribute('data-session-id', String(s.id));
      btn.textContent = 'View Details';
      btn.addEventListener('click', () => {
        if (onSelectSession) onSelectSession(Number(s.id));
      });
      tdAction.appendChild(btn);

      tr.append(tdId, tdDate, tdDur, tdAlerts, tdEvents, tdLongest, tdAction);
      this.historyTableBody.appendChild(tr);
    });
  }

  /**
   * Displays the details card for a specific historical session using safe DOM methods.
   * @param {object} session
   */
  showHistoryDetail(session) {
    if (!this.historyDetailCard) return;

    this.historyDetailTitle.textContent = `Session #${session.id} Details`;
    this.hdStarted.textContent = session.startedAt ? new Date(session.startedAt).toLocaleString() : '--';
    this.hdEnded.textContent = session.endedAt ? new Date(session.endedAt).toLocaleString() : '--';

    const mins = Math.floor((session.durationSeconds || 0) / 60);
    const secs = (session.durationSeconds || 0) % 60;
    this.hdDuration.textContent = `${mins}m ${secs}s`;

    this.hdAlerts.textContent = session.totalAlerts ?? 0;
    this.hdEventsCount.textContent = session.totalEvents ?? (session.events ? session.events.length : 0);
    this.hdLongest.textContent = session.longestSustainedSeconds ? `${Number(session.longestSustainedSeconds).toFixed(1)}s` : '--';

    // Render events table safely using DOM textContent (prevents Stored XSS)
    const events = session.events || [];
    this.hdEventsTableBody.replaceChildren();
    if (events.length === 0) {
      const emptyTr = document.createElement('tr');
      const emptyTd = document.createElement('td');
      emptyTd.colSpan = 5;
      emptyTd.className = 'empty-events-cell';
      emptyTd.textContent = 'No sustained deviation events recorded in this session.';
      emptyTr.appendChild(emptyTd);
      this.hdEventsTableBody.appendChild(emptyTr);
    } else {
      for (const e of events) {
        const tr = createSafeEventRow({
          time: e?.occurredAt || '--',
          measurement: e?.measurement || '--',
          peakDeviation: e?.peakDeviation,
          durationSeconds: e?.durationSeconds || 0,
          type: e?.eventType || 'Sustained',
          typeFirst: true
        });
        this.hdEventsTableBody.appendChild(tr);
      }
    }

    // Reset insights panel
    if (this.hdInsightsPanel) this.hdInsightsPanel.classList.add('hidden');
    if (this.hdInsightsStatus) this.hdInsightsStatus.textContent = '';
    if (this.hdInsightsSummary) this.hdInsightsSummary.replaceChildren();
    if (this.hdInsightsRecommendation) {
      this.hdInsightsRecommendation.replaceChildren();
      this.hdInsightsRecommendation.classList.add('hidden');
    }
    if (this.hdFetchInsightsBtn) {
      this.hdFetchInsightsBtn.disabled = false;
      this.hdFetchInsightsBtn.setAttribute('data-session-id', session.id);
    }

    this.historyDetailCard.classList.remove('hidden');
    this.historyDetailCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  /**
   * Hides the historical session details card.
   */
  hideHistoryDetail() {
    if (this.historyDetailCard) {
      this.historyDetailCard.classList.add('hidden');
    }
  }

  /**
   * Safely renders summary markdown inside the specified container.
   * @param {HTMLElement|null} container
   * @param {string|null} summaryText
   */
  renderInsightSummary(container, summaryText) {
    if (!container) return;
    container.innerHTML = renderSafeMarkdown(summaryText || 'No summary returned.');
  }

  /**
   * Safely renders recommendation text with structured styling.
   * @param {HTMLElement|null} container
   * @param {string|null} recommendationText
   */
  renderInsightRecommendation(container, recommendationText) {
    if (!container) return;
    if (!recommendationText || typeof recommendationText !== 'string' || !recommendationText.trim()) {
      container.innerHTML = '';
      container.classList.add('hidden');
      return;
    }
    container.classList.remove('hidden');
    // Strip leading "Recommendation:" if already present in text to avoid duplication
    const cleaned = recommendationText.replace(/^(\*\*|__)?Recommendation(?::)?\1(?::)?\s*/i, '').trim();
    container.innerHTML = `
      <div class="insight-recommendation-box">
        <span class="insight-recommendation-badge">💡 Practical Recommendation</span>
        <div class="insight-recommendation-text">${renderSafeMarkdown(cleaned)}</div>
      </div>
    `;
  }

  /**
   * Renders AI insights for a selected historical session.
   * @param {object} data
   */
  renderHistoryInsights(data) {
    if (!this.hdInsightsPanel) return;

    this.hdInsightsRisk.textContent = data.riskLevel || 'Unavailable';
    this.hdInsightsDuration.textContent = `${data.durationMinutes ?? 0} min`;
    this.hdInsightsEvents.textContent = data.deviationEvents ?? 0;
    this.renderInsightSummary(this.hdInsightsSummary, data.summary);
    this.renderInsightRecommendation(this.hdInsightsRecommendation, data.recommendation);
    this.hdInsightsProvider.textContent = data.provider || 'Rule-based';
    this.hdInsightsNote.textContent = data.note || data.method || 'Not a medical assessment.';

    this.hdInsightsPanel.classList.remove('hidden');
  }
}

/**
 * Builds a table row element safely using textContent (zero HTML interpolation)
 * to prevent stored XSS from session event payloads.
 * @param {{ time: string, measurement: string, peakDeviation: number|null|undefined, durationSeconds: number, type: string, typeFirst?: boolean }} evt
 * @param {Document} [doc]
 * @returns {HTMLTableRowElement}
 */
export function createSafeEventRow(evt, doc = document) {
  const tr = doc.createElement('tr');

  const tdTime = doc.createElement('td');
  tdTime.textContent = String(evt.time ?? '--');

  const tdMeasurement = doc.createElement('td');
  const strong = doc.createElement('strong');
  strong.textContent = String(evt.measurement ?? '--');
  tdMeasurement.appendChild(strong);

  const numericPeak = Number(evt.peakDeviation);
  const peakText = Number.isFinite(numericPeak) && numericPeak !== 0 ? `+${numericPeak.toFixed(1)}°` : '+0.0°';
  const tdPeak = doc.createElement('td');
  tdPeak.textContent = peakText;

  const tdDuration = doc.createElement('td');
  tdDuration.textContent = `${Math.max(0, Math.round(Number(evt.durationSeconds) || 0))}s`;

  const tdType = doc.createElement('td');
  const badge = doc.createElement('span');
  badge.className = 'event-type-badge';
  badge.textContent = String(evt.type ?? 'Sustained');
  tdType.appendChild(badge);

  if (evt.typeFirst) {
    tr.append(tdTime, tdMeasurement, tdType, tdPeak, tdDuration);
  } else {
    tr.append(tdTime, tdMeasurement, tdPeak, tdDuration, tdType);
  }

  return tr;
}

/**
 * Safely escapes HTML special characters to prevent XSS / markup injection.
 * @param {string} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Formats inline Markdown elements (bold, italic, code).
 * @param {string} str
 * @returns {string}
 */
export function formatInlineMarkdown(str) {
  if (!str) return '';
  return str
    .replace(/\*\*([^*]+)\*\*/g, '<strong class="insight-bold">$1</strong>')
    .replace(/__([^_]+)__/g, '<strong class="insight-bold">$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*([^*]|$)/g, '$1<em>$2</em>$3')
    .replace(/`([^`]+)`/g, '<code class="insight-code">$1</code>');
}

/**
 * Formats body lines into paragraphs and list structures.
 * @param {string} bodyText
 * @returns {string}
 */
export function formatBodyLines(bodyText) {
  if (!bodyText) return '';
  const lines = bodyText.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return '';

  let html = '';
  let inUl = false;
  let inOl = false;

  for (const line of lines) {
    const ulMatch = line.match(/^[-*•]\s+(.+)$/);
    const olMatch = line.match(/^(\d+)\.\s+(.+)$/);

    if (ulMatch) {
      if (inOl) { html += '</ol>'; inOl = false; }
      if (!inUl) { html += '<ul class="insight-list">'; inUl = true; }
      html += `<li>${formatInlineMarkdown(ulMatch[1])}</li>`;
    } else if (olMatch) {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (!inOl) { html += '<ol class="insight-list">'; inOl = true; }
      html += `<li>${formatInlineMarkdown(olMatch[2])}</li>`;
    } else {
      if (inUl) { html += '</ul>'; inUl = false; }
      if (inOl) { html += '</ol>'; inOl = false; }
      html += `<p class="insight-text">${formatInlineMarkdown(line)}</p>`;
    }
  }

  if (inUl) html += '</ul>';
  if (inOl) html += '</ol>';
  return html;
}

/**
 * Safely parses and renders Markdown text into sanitized HTML structure.
 * Converts bold sections (**Heading:** text) and Markdown headings (# Heading)
 * into styled section containers while escaping all HTML injection vectors.
 * @param {string} text
 * @returns {string}
 */
export function renderSafeMarkdown(text) {
  if (!text || typeof text !== 'string') return '';
  const escaped = escapeHtml(text.trim());
  const rawBlocks = escaped.split(/\n\s*\n+/).map(b => b.trim()).filter(Boolean);
  if (rawBlocks.length === 0) return '';

  const processed = [];
  for (let i = 0; i < rawBlocks.length; i++) {
    const b = rawBlocks[i];

    // Markdown # heading
    const hMatch = b.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const title = hMatch[2].trim();
      if (i + 1 < rawBlocks.length && !rawBlocks[i + 1].match(/^(#{1,4})\s+/) && !rawBlocks[i + 1].match(/^(\*\*|__).+\1(?::)?$/)) {
        processed.push({ type: 'section', title, body: rawBlocks[i + 1] });
        i++;
      } else {
        processed.push({ type: 'heading', title });
      }
      continue;
    }

    // Bold heading: **Heading:** or **Heading**
    const firstLineEnd = b.indexOf('\n');
    const firstLine = (firstLineEnd === -1 ? b : b.substring(0, firstLineEnd)).trim();
    const restLines = firstLineEnd === -1 ? '' : b.substring(firstLineEnd + 1).trim();

    const boldMatch = firstLine.match(/^(\*\*|__)(.+?)(?::)?\1(?::)?(?:\s*-\s*|\s*:\s*|\s+)?(.*)$/);
    if (boldMatch) {
      const title = boldMatch[2].trim();
      const firstLineRest = boldMatch[3].trim();
      const inlineBody = firstLineRest ? (firstLineRest + (restLines ? '\n' + restLines : '')) : restLines;

      if (inlineBody) {
        processed.push({ type: 'section', title, body: inlineBody });
      } else if (i + 1 < rawBlocks.length && !rawBlocks[i + 1].match(/^(#{1,4})\s+/) && !rawBlocks[i + 1].match(/^(\*\*|__).+\1(?::)?$/)) {
        processed.push({ type: 'section', title, body: rawBlocks[i + 1] });
        i++;
      } else {
        processed.push({ type: 'heading', title });
      }
      continue;
    }

    // Regular body block
    processed.push({ type: 'body', body: b });
  }

  return processed.map(item => {
    if (item.type === 'section') {
      return `<div class="insight-section"><h5 class="insight-section-title">${formatInlineMarkdown(item.title)}</h5><div class="insight-section-body">${formatBodyLines(item.body)}</div></div>`;
    }
    if (item.type === 'heading') {
      return `<h5 class="insight-section-title">${formatInlineMarkdown(item.title)}</h5>`;
    }
    return `<div class="insight-section-body">${formatBodyLines(item.body)}</div>`;
  }).join('');
}
