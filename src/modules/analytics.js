/**
 * Posture Analytics & Safe SVG Chart Module
 * Computes real metrics strictly from persisted session and event data.
 * Never invents measurements, trends, or improvement percentages.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * Classifies session risk consistently with backend InsightService thresholds.
 * @param {object} session
 * @returns {'High' | 'Moderate' | 'Low'}
 */
export function classifySessionRisk(session) {
  const events = Number(session?.totalEvents ?? (Array.isArray(session?.events) ? session.events.length : 0));
  const alerts = Number(session?.totalAlerts ?? 0);
  const longest = Number(session?.longestSustainedSeconds ?? 0);

  if (events >= 8 || longest >= 60) return 'High';
  if (events >= 3 || alerts >= 2) return 'Moderate';
  return 'Low';
}

/**
 * Computes summary KPI metrics across all saved sessions.
 * @param {Array<object>} sessions
 */
export function computeDashboardMetrics(sessions) {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return {
      totalSessions: 0,
      avgDurationMinutes: 0,
      totalAlerts: 0,
      totalEvents: 0,
      cleanSessions: 0,
      latestRisk: null,
      latestSessionId: null
    };
  }

  let totalDurationSec = 0;
  let totalAlerts = 0;
  let totalEvents = 0;
  let cleanSessions = 0;

  for (const s of sessions) {
    totalDurationSec += Math.max(0, Number(s?.durationSeconds) || 0);
    totalAlerts += Math.max(0, Number(s?.totalAlerts) || 0);
    const evCount = Math.max(0, Number(s?.totalEvents ?? (Array.isArray(s?.events) ? s.events.length : 0)));
    totalEvents += evCount;
    if (evCount === 0) cleanSessions++;
  }

  // Sort copy newest first to determine latest session reliably
  const sorted = [...sessions].sort((a, b) => {
    const tA = a?.startedAt ? Date.parse(a.startedAt) : 0;
    const tB = b?.startedAt ? Date.parse(b.startedAt) : 0;
    return tB - tA || (Number(b?.id) || 0) - (Number(a?.id) || 0);
  });

  const latest = sorted[0];
  return {
    totalSessions: sessions.length,
    avgDurationMinutes: Math.round((totalDurationSec / sessions.length / 60) * 10) / 10,
    totalAlerts,
    totalEvents,
    cleanSessions,
    latestRisk: classifySessionRisk(latest),
    latestSessionId: latest?.id ?? null
  };
}

/**
 * Aggregates sustained deviation events across saved sessions by measurement name.
 * @param {Array<object>} sessions
 * @returns {Array<{ measurement: string, count: number, maxPeak: number }>}
 */
export function computeMetricBreakdown(sessions) {
  const map = new Map();
  if (!Array.isArray(sessions)) return [];

  for (const s of sessions) {
    if (!Array.isArray(s?.events)) continue;
    for (const e of s.events) {
      const name = String(e?.measurement || 'Other').trim() || 'Other';
      const peak = Math.max(0, Number(e?.peakDeviation) || 0);
      const existing = map.get(name) || { measurement: name, count: 0, maxPeak: 0 };
      existing.count += 1;
      existing.maxPeak = Math.max(existing.maxPeak, peak);
      map.set(name, existing);
    }
  }

  return [...map.values()].sort((a, b) => b.count - a.count);
}

/**
 * Filters and sorts historical sessions for the Session History table.
 * @param {Array<object>} sessions
 * @param {{ search?: string, risk?: string, sort?: string }} options
 * @returns {Array<object>}
 */
export function filterAndSortSessions(sessions, { search = '', risk = 'ALL', sort = 'newest' } = {}) {
  if (!Array.isArray(sessions)) return [];
  const q = String(search || '').trim().toLowerCase();

  let list = sessions.filter((s) => {
    if (risk && risk !== 'ALL' && classifySessionRisk(s) !== risk) {
      return false;
    }
    if (!q) return true;
    const idStr = `#${s?.id ?? ''}`.toLowerCase();
    const dateStr = s?.startedAt ? new Date(s.startedAt).toLocaleString().toLowerCase() : '';
    const riskStr = classifySessionRisk(s).toLowerCase();
    return idStr.includes(q) || String(s?.id ?? '').includes(q) || dateStr.includes(q) || riskStr.includes(q);
  });

  list = [...list].sort((a, b) => {
    const tA = a?.startedAt ? Date.parse(a.startedAt) : 0;
    const tB = b?.startedAt ? Date.parse(b.startedAt) : 0;
    if (sort === 'oldest') return tA - tB;
    if (sort === 'most-alerts') return (Number(b?.totalAlerts) || 0) - (Number(a?.totalAlerts) || 0);
    if (sort === 'most-events') return (Number(b?.totalEvents) || 0) - (Number(a?.totalEvents) || 0);
    if (sort === 'longest') return (Number(b?.durationSeconds) || 0) - (Number(a?.durationSeconds) || 0);
    return tB - tA || (Number(b?.id) || 0) - (Number(a?.id) || 0);
  });

  return list;
}

/**
 * Computes real Weekly (last 7 days) and Monthly (last 30 days) posture summaries
 * strictly from persisted session timestamps and metrics.
 * @param {Array<object>} sessions
 * @param {number} [nowMs]
 */
export function computeTimeWindowAnalytics(sessions, nowMs = Date.now()) {
  const summarizeWindow = (days) => {
    const cutoff = nowMs - days * 24 * 60 * 60 * 1000;
    const inWindow = Array.isArray(sessions)
      ? sessions.filter((s) => {
          const ts = s?.startedAt ? Date.parse(s.startedAt) : NaN;
          return Number.isFinite(ts) && ts >= cutoff && ts <= nowMs + 60 * 60 * 1000;
        })
      : [];

    if (inWindow.length === 0) {
      return {
        days,
        sessions: 0,
        durationMinutes: 0,
        totalAlerts: 0,
        totalEvents: 0,
        avgAlertsPerSession: 0,
        cleanRatePercent: 0
      };
    }

    let durationSec = 0;
    let totalAlerts = 0;
    let totalEvents = 0;
    let cleanCount = 0;

    for (const s of inWindow) {
      durationSec += Math.max(0, Number(s?.durationSeconds) || 0);
      totalAlerts += Math.max(0, Number(s?.totalAlerts) || 0);
      const ev = Math.max(0, Number(s?.totalEvents ?? (Array.isArray(s?.events) ? s.events.length : 0)));
      totalEvents += ev;
      if (ev === 0) cleanCount++;
    }

    return {
      days,
      sessions: inWindow.length,
      durationMinutes: Math.round((durationSec / 60) * 10) / 10,
      totalAlerts,
      totalEvents,
      avgAlertsPerSession: Math.round((totalAlerts / inWindow.length) * 10) / 10,
      cleanRatePercent: Math.round((cleanCount / inWindow.length) * 100)
    };
  };

  return {
    weekly: summarizeWindow(7),
    monthly: summarizeWindow(30)
  };
}

/**
 * Slices an array into a single page with safe bounds clamping.
 * @template T
 * @param {Array<T>} items
 * @param {number} page
 * @param {number} pageSize
 */
export function paginateItems(items, page = 1, pageSize = 10) {
  const list = Array.isArray(items) ? items : [];
  const safeSize = Math.max(1, Number(pageSize) || 10);
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const start = (currentPage - 1) * safeSize;
  return {
    items: list.slice(start, start + safeSize),
    currentPage,
    totalPages,
    totalItems,
    hasPrev: currentPage > 1,
    hasNext: currentPage < totalPages
  };
}

function createSvgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Renders a crisp, accessible SVG trend chart showing Alerts and Deviation Events
 * across the most recent saved sessions (oldest -> newest left-to-right).
 * @param {HTMLElement|null} container
 * @param {Array<object>} sessions
 */
export function renderTrendChart(container, sessions) {
  if (!container) return;
  container.replaceChildren();

  if (!Array.isArray(sessions) || sessions.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No saved sessions yet. Complete a monitoring session to view real trend data.';
    container.appendChild(empty);
    return;
  }

  const ordered = [...sessions]
    .sort((a, b) => {
      const tA = a?.startedAt ? Date.parse(a.startedAt) : 0;
      const tB = b?.startedAt ? Date.parse(b.startedAt) : 0;
      return tA - tB || (Number(a?.id) || 0) - (Number(b?.id) || 0);
    })
    .slice(-10);

  const width = 560;
  const height = 220;
  const padL = 38;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const maxVal = Math.max(
    4,
    ...ordered.map((s) => Math.max(Number(s?.totalAlerts) || 0, Number(s?.totalEvents) || 0))
  );

  const svg = createSvgEl('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'analytics-svg',
    role: 'img',
    'aria-label': 'Session alerts and deviation events trend chart'
  });

  // Grid lines & Y ticks
  const steps = 4;
  for (let i = 0; i <= steps; i++) {
    const val = Math.round((maxVal * i) / steps);
    const y = padT + plotH - (plotH * i) / steps;
    svg.appendChild(createSvgEl('line', {
      x1: padL, y1: y, x2: width - padR, y2: y,
      stroke: '#e2e8f0', 'stroke-width': 1, 'stroke-dasharray': i === 0 ? 'none' : '3,3'
    }));
    const label = createSvgEl('text', {
      x: padL - 8, y: y + 4, 'text-anchor': 'end', fill: '#64748b', 'font-size': 10
    });
    label.textContent = String(val);
    svg.appendChild(label);
  }

  const getX = (idx) => (ordered.length === 1 ? padL + plotW / 2 : padL + (plotW * idx) / (ordered.length - 1));
  const getY = (val) => padT + plotH - (plotH * Math.max(0, val)) / maxVal;

  const alertPts = ordered.map((s, i) => `${getX(i)},${getY(Number(s?.totalAlerts) || 0)}`).join(' ');
  const eventPts = ordered.map((s, i) => `${getX(i)},${getY(Number(s?.totalEvents) || 0)}`).join(' ');

  if (ordered.length > 1) {
    svg.appendChild(createSvgEl('polyline', {
      points: eventPts, fill: 'none', stroke: '#2563eb', 'stroke-width': 2.2, 'stroke-linejoin': 'round'
    }));
    svg.appendChild(createSvgEl('polyline', {
      points: alertPts, fill: 'none', stroke: '#0f243f', 'stroke-width': 2.2, 'stroke-dasharray': '5,3', 'stroke-linejoin': 'round'
    }));
  }

  ordered.forEach((s, i) => {
    const x = getX(i);
    const ev = Number(s?.totalEvents) || 0;
    const al = Number(s?.totalAlerts) || 0;

    const cEv = createSvgEl('circle', { cx: x, cy: getY(ev), r: 4, fill: '#2563eb', stroke: '#ffffff', 'stroke-width': 1.5 });
    const tEv = createSvgEl('title');
    tEv.textContent = `Session #${s.id}: ${ev} event(s)`;
    cEv.appendChild(tEv);
    svg.appendChild(cEv);

    const cAl = createSvgEl('circle', { cx: x, cy: getY(al), r: 3.5, fill: '#0f243f', stroke: '#ffffff', 'stroke-width': 1.5 });
    const tAl = createSvgEl('title');
    tAl.textContent = `Session #${s.id}: ${al} alert(s)`;
    cAl.appendChild(tAl);
    svg.appendChild(cAl);

    const xLabel = createSvgEl('text', {
      x, y: height - 10, 'text-anchor': 'middle', fill: '#64748b', 'font-size': 10
    });
    xLabel.textContent = `#${s.id ?? i + 1}`;
    svg.appendChild(xLabel);
  });

  container.appendChild(svg);

  // Clean HTML legend
  const legend = document.createElement('div');
  legend.className = 'chart-legend';
  legend.innerHTML = '';
  for (const [color, text] of [['#2563eb', 'Sustained Events'], ['#0f243f', 'Audio Alerts']]) {
    const item = document.createElement('span');
    item.className = 'legend-item';
    const dot = document.createElement('span');
    dot.className = 'legend-dot';
    dot.style.backgroundColor = color;
    const lbl = document.createElement('span');
    lbl.textContent = text;
    item.append(dot, lbl);
    legend.appendChild(item);
  }
  container.appendChild(legend);
}

/**
 * Renders a horizontal bar chart for sustained deviation counts per posture metric.
 * @param {HTMLElement|null} container
 * @param {Array<{ measurement: string, count: number, maxPeak: number }>} breakdown
 */
export function renderMetricBreakdownChart(container, breakdown) {
  if (!container) return;
  container.replaceChildren();

  if (!Array.isArray(breakdown) || breakdown.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'chart-empty';
    empty.textContent = 'No sustained deviation events recorded across saved sessions yet.';
    container.appendChild(empty);
    return;
  }

  const maxCount = Math.max(1, ...breakdown.map((b) => b.count));
  const palette = ['#2563eb', '#0f243f', '#3b82f6', '#64748b'];

  const list = document.createElement('div');
  list.className = 'breakdown-bars';

  breakdown.forEach((item, idx) => {
    const row = document.createElement('div');
    row.className = 'breakdown-row';

    const meta = document.createElement('div');
    meta.className = 'breakdown-meta';
    const nameEl = document.createElement('span');
    nameEl.className = 'breakdown-name';
    nameEl.textContent = item.measurement;
    const statEl = document.createElement('span');
    statEl.className = 'breakdown-stat';
    statEl.textContent = `${item.count} event${item.count === 1 ? '' : 's'} • peak +${item.maxPeak.toFixed(1)}°`;
    meta.append(nameEl, statEl);

    const track = document.createElement('div');
    track.className = 'breakdown-track';
    const fill = document.createElement('div');
    fill.className = 'breakdown-fill';
    fill.style.width = `${Math.max(8, Math.round((item.count / maxCount) * 100))}%`;
    fill.style.backgroundColor = palette[idx % palette.length];
    track.appendChild(fill);

    row.append(meta, track);
    list.appendChild(row);
  });

  container.appendChild(list);
}
