import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafeEventRow } from '../src/modules/ui.js';
import { PostureMonitor } from '../src/modules/postureMonitor.js';

function createMockDocument() {
  class MockElement {
    constructor(tagName) {
      this.tagName = tagName.toUpperCase();
      this.children = [];
      this.className = '';
      this._textContent = '';
      this._innerHTMLWrites = 0;
    }

    set textContent(val) {
      this._textContent = String(val);
    }

    get textContent() {
      if (this.children.length === 0) return this._textContent;
      return this.children.map((c) => c.textContent).join('');
    }

    set innerHTML(_val) {
      this._innerHTMLWrites++;
      throw new Error('Unsafe innerHTML assignment is forbidden in createSafeEventRow');
    }

    appendChild(child) {
      this.children.push(child);
      return child;
    }

    append(...nodes) {
      for (const n of nodes) this.children.push(n);
    }
  }

  return {
    createElement: (tag) => new MockElement(tag)
  };
}

test('createSafeEventRow prevents stored XSS by avoiding innerHTML and using textContent', () => {
  const mockDoc = createMockDocument();
  const maliciousPayload = {
    time: '<img src=x onerror=alert("time")>',
    measurement: '<script>alert("xss")</script>Head / Neck',
    peakDeviation: 15.4,
    durationSeconds: 12,
    type: '"><svg onload=alert(1)>Sustained',
    typeFirst: true
  };

  const tr = createSafeEventRow(maliciousPayload, mockDoc);
  assert.equal(tr.tagName, 'TR');
  assert.equal(tr.children.length, 5);

  // Column order for typeFirst=true: time, measurement, type, peak, duration
  assert.equal(tr.children[0].textContent, '<img src=x onerror=alert("time")>');
  assert.equal(tr.children[1].children[0].tagName, 'STRONG');
  assert.equal(tr.children[1].children[0].textContent, '<script>alert("xss")</script>Head / Neck');
  assert.equal(tr.children[2].children[0].tagName, 'SPAN');
  assert.equal(tr.children[2].children[0].textContent, '"><svg onload=alert(1)>Sustained');
  assert.equal(tr.children[3].textContent, '+15.4°');
  assert.equal(tr.children[4].textContent, '12s');
});

test('PostureMonitor.stopSession freezes session duration cleanly without upward drift', () => {
  const monitor = new PostureMonitor();
  monitor.startSession(1000);

  // Simulate session ending at 61,000 ms (60 seconds elapsed)
  monitor.stopSession(61000);

  // Even if queried much later with a larger timestamp, duration remains frozen at 01:00
  const statsLater = monitor.getSessionStats(180000);
  assert.equal(statsLater.sessionDurationStr, '01:00');

  const payload = monitor.getPersistencePayload('2026-12-18T09:00:00Z', '2026-12-18T09:01:00Z');
  assert.equal(payload.durationSeconds, 60);
});

test('PostureMonitor.resetAllMetricStates clears pending deviation timers and warnings on recalibration', () => {
  const monitor = new PostureMonitor();
  monitor.startSession(1000);
  const oldBaseline = { headNeckAngle: 5.0, torsoInclination: null, shoulderAlignment: 1.0 };

  // Build up a sustained warning under old baseline
  const devHigh = { headNeckAngle: 15.0, torsoInclination: null, shoulderAlignment: 0.5 };
  monitor.processFrame(devHigh, oldBaseline, 2000);
  const sustained = monitor.processFrame(devHigh, oldBaseline, 7200);
  assert.equal(sustained.hasWarning, true);
  assert.equal(sustained.postureStatus, 'SUSTAINED_DEVIATION');

  // Recalibration triggers resetAllMetricStates()
  monitor.resetAllMetricStates();

  // Immediately evaluate normal posture under new baseline -> must return NORMAL with no lingering warning
  const newBaseline = { headNeckAngle: 14.0, torsoInclination: null, shoulderAlignment: 1.0 };
  const afterRecal = monitor.processFrame(
    { headNeckAngle: 1.0, torsoInclination: null, shoulderAlignment: 0.5 },
    newBaseline,
    7300
  );
  assert.equal(afterRecal.postureStatus, 'NORMAL');
  assert.equal(afterRecal.hasWarning, false);

  // Starting a brand new session resets alerts, events, and end time
  monitor.startSession(10000);
  assert.equal(monitor.sessionEndTime, null);
  assert.equal(monitor.totalAlerts, 0);
  assert.equal(monitor.events.length, 0);
});
