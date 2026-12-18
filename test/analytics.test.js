import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifySessionRisk,
  computeDashboardMetrics,
  computeMetricBreakdown,
  computeTimeWindowAnalytics,
  filterAndSortSessions,
  paginateItems
} from '../src/modules/analytics.js';

const SAMPLE_SESSIONS = [
  {
    id: 1,
    startedAt: '2026-12-01T09:00:00Z',
    durationSeconds: 600,
    totalAlerts: 0,
    totalEvents: 0,
    longestSustainedSeconds: 0,
    events: []
  },
  {
    id: 2,
    startedAt: '2026-12-02T10:00:00Z',
    durationSeconds: 1200,
    totalAlerts: 3,
    totalEvents: 3,
    longestSustainedSeconds: 18.5,
    events: [
      { measurement: 'Head / Neck Angle', peakDeviation: 14.2, durationSeconds: 18 },
      { measurement: 'Head / Neck Angle', peakDeviation: 16.0, durationSeconds: 12 },
      { measurement: 'Shoulder Alignment', peakDeviation: 10.5, durationSeconds: 9 }
    ]
  },
  {
    id: 3,
    startedAt: '2026-12-03T11:00:00Z',
    durationSeconds: 1800,
    totalAlerts: 5,
    totalEvents: 8,
    longestSustainedSeconds: 65.0,
    events: [
      { measurement: 'Torso Inclination', peakDeviation: 15.1, durationSeconds: 65 }
    ]
  }
];

test('classifySessionRisk matches backend thresholds', () => {
  assert.equal(classifySessionRisk(SAMPLE_SESSIONS[0]), 'Low');
  assert.equal(classifySessionRisk(SAMPLE_SESSIONS[1]), 'Moderate');
  assert.equal(classifySessionRisk(SAMPLE_SESSIONS[2]), 'High');
});

test('computeDashboardMetrics handles empty list gracefully without inventing data', () => {
  const empty = computeDashboardMetrics([]);
  assert.equal(empty.totalSessions, 0);
  assert.equal(empty.avgDurationMinutes, 0);
  assert.equal(empty.totalAlerts, 0);
  assert.equal(empty.cleanSessions, 0);
  assert.equal(empty.latestRisk, null);
  assert.equal(empty.latestSessionId, null);
});

test('computeDashboardMetrics computes accurate KPIs from real sessions', () => {
  const kpis = computeDashboardMetrics(SAMPLE_SESSIONS);
  assert.equal(kpis.totalSessions, 3);
  assert.equal(kpis.avgDurationMinutes, 20.0);
  assert.equal(kpis.totalAlerts, 8);
  assert.equal(kpis.totalEvents, 11);
  assert.equal(kpis.cleanSessions, 1);
  assert.equal(kpis.latestRisk, 'High');
  assert.equal(kpis.latestSessionId, 3);
});

test('computeMetricBreakdown aggregates deviation counts and max peak accurately', () => {
  const breakdown = computeMetricBreakdown(SAMPLE_SESSIONS);
  assert.equal(breakdown[0].measurement, 'Head / Neck Angle');
  assert.equal(breakdown[0].count, 2);
  assert.equal(breakdown[0].maxPeak, 16.0);
  assert.equal(breakdown.find((b) => b.measurement === 'Torso Inclination').maxPeak, 15.1);
});

test('filterAndSortSessions filters by risk, search text, and sorts correctly', () => {
  const highOnly = filterAndSortSessions(SAMPLE_SESSIONS, { risk: 'High' });
  assert.equal(highOnly.length, 1);
  assert.equal(highOnly[0].id, 3);

  const byId = filterAndSortSessions(SAMPLE_SESSIONS, { search: '#2' });
  assert.equal(byId.length, 1);
  assert.equal(byId[0].id, 2);

  const oldest = filterAndSortSessions(SAMPLE_SESSIONS, { sort: 'oldest' });
  assert.deepEqual(oldest.map((s) => s.id), [1, 2, 3]);

  const mostAlerts = filterAndSortSessions(SAMPLE_SESSIONS, { sort: 'most-alerts' });
  assert.deepEqual(mostAlerts.map((s) => s.id), [3, 2, 1]);
});

test('computeTimeWindowAnalytics calculates weekly and monthly windows accurately', () => {
  const nowMs = Date.parse('2026-12-19T12:00:00Z');
  const sessions = [
    { id: 10, startedAt: '2026-12-18T12:00:00Z', durationSeconds: 600, totalAlerts: 0, totalEvents: 0 }, // within 7d
    { id: 11, startedAt: '2026-12-15T12:00:00Z', durationSeconds: 1200, totalAlerts: 2, totalEvents: 3 }, // within 7d
    { id: 12, startedAt: '2026-12-01T12:00:00Z', durationSeconds: 600, totalAlerts: 4, totalEvents: 5 }, // within 30d only
    { id: 13, startedAt: '2026-10-01T12:00:00Z', durationSeconds: 600, totalAlerts: 9, totalEvents: 9 }  // older than 30d
  ];
  const { weekly, monthly } = computeTimeWindowAnalytics(sessions, nowMs);
  assert.equal(weekly.sessions, 2);
  assert.equal(weekly.durationMinutes, 30.0);
  assert.equal(weekly.avgAlertsPerSession, 1.0);
  assert.equal(weekly.cleanRatePercent, 50);

  assert.equal(monthly.sessions, 3);
  assert.equal(monthly.totalAlerts, 6);
  assert.equal(monthly.cleanRatePercent, 33);

  const empty = computeTimeWindowAnalytics([], nowMs);
  assert.equal(empty.weekly.sessions, 0);
  assert.equal(empty.monthly.sessions, 0);
});

test('paginateItems slices pages safely and clamps out-of-range page numbers', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);
  const p1 = paginateItems(items, 1, 10);
  assert.equal(p1.totalPages, 3);
  assert.equal(p1.items.length, 10);
  assert.equal(p1.hasPrev, false);
  assert.equal(p1.hasNext, true);

  const p3 = paginateItems(items, 99, 10);
  assert.equal(p3.currentPage, 3);
  assert.deepEqual(p3.items, [21, 22, 23]);
  assert.equal(p3.hasPrev, true);
  assert.equal(p3.hasNext, false);
});
