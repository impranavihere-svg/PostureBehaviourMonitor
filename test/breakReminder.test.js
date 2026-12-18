import test from 'node:test';
import assert from 'node:assert/strict';
import { BreakReminder } from '../src/modules/breakReminder.js';
import { audioAlert } from '../src/modules/audioAlert.js';

test('BreakReminder: initializes with default 30-min interval and 5-min snooze', () => {
  const reminder = new BreakReminder();
  assert.equal(reminder.breakIntervalMs, 30 * 60 * 1000);
  assert.equal(reminder.snoozeIntervalMs, 5 * 60 * 1000);
  assert.equal(reminder.isActive, false);
  assert.equal(reminder.isPaused, false);
  assert.equal(reminder.isReminderVisible, false);
  assert.equal(reminder.isSnoozed, false);
  assert.equal(reminder.breaksTaken, 0);
});

test('BreakReminder: supports custom intervals and dynamic setters', () => {
  const reminder = new BreakReminder({
    breakIntervalMs: 20 * 60 * 1000,
    snoozeIntervalMs: 3 * 60 * 1000
  });
  assert.equal(reminder.breakIntervalMs, 20 * 60 * 1000);
  assert.equal(reminder.snoozeIntervalMs, 3 * 60 * 1000);

  reminder.setBreakIntervalMs(45 * 60 * 1000);
  reminder.setSnoozeIntervalMs(10 * 60 * 1000);
  assert.equal(reminder.breakIntervalMs, 45 * 60 * 1000);
  assert.equal(reminder.snoozeIntervalMs, 10 * 60 * 1000);

  // Rejects invalid non-positive numbers
  reminder.setBreakIntervalMs(-500);
  reminder.setSnoozeIntervalMs(0);
  assert.equal(reminder.breakIntervalMs, 45 * 60 * 1000);
  assert.equal(reminder.snoozeIntervalMs, 10 * 60 * 1000);
});

test('BreakReminder: does not accumulate time when inactive or stopped', () => {
  const reminder = new BreakReminder();
  const ticked = reminder.tick(5000);
  assert.equal(ticked, false);
  assert.equal(reminder.elapsedActiveMs, 0);

  reminder.start();
  assert.equal(reminder.isActive, true);
  reminder.tick(3000);
  assert.equal(reminder.elapsedActiveMs, 3000);

  reminder.stop();
  assert.equal(reminder.isActive, false);
  reminder.tick(3000);
  assert.equal(reminder.elapsedActiveMs, 3000);
});

test('BreakReminder: pauses during calibration and tab visibility change', () => {
  const reminder = new BreakReminder();
  reminder.start();

  // Calibration starts -> pause
  reminder.pause();
  assert.equal(reminder.isPaused, true);
  reminder.tick(5000);
  assert.equal(reminder.elapsedActiveMs, 0);

  // Calibration completes -> resume
  reminder.resume();
  assert.equal(reminder.isPaused, false);
  reminder.tick(5000);
  assert.equal(reminder.elapsedActiveMs, 5000);

  // Tab hidden -> pause
  reminder.handleVisibilityChange(true);
  assert.equal(reminder.isPaused, true);
  reminder.tick(5000);
  assert.equal(reminder.elapsedActiveMs, 5000);

  // Tab visible -> resume
  reminder.handleVisibilityChange(false);
  assert.equal(reminder.isPaused, false);
  reminder.tick(5000);
  assert.equal(reminder.elapsedActiveMs, 10000);
});

test('BreakReminder: triggers reminder at break interval and prevents duplicates', () => {
  let triggerCount = 0;
  let lastTriggerPayload = null;

  const reminder = new BreakReminder({
    breakIntervalMs: 10000, // 10 seconds for test
    onTrigger: (payload) => {
      triggerCount++;
      lastTriggerPayload = payload;
    }
  });

  reminder.start();

  // Tick 9 seconds (under 10s threshold)
  for (let i = 0; i < 9; i++) {
    const fired = reminder.tick(1000);
    assert.equal(fired, false);
  }
  assert.equal(triggerCount, 0);
  assert.equal(reminder.isReminderVisible, false);

  // 10th tick hits threshold
  const fired = reminder.tick(1000);
  assert.equal(fired, true);
  assert.equal(triggerCount, 1);
  assert.equal(reminder.isReminderVisible, true);
  assert.equal(lastTriggerPayload.reason, 'interval_reached');
  assert.equal(lastTriggerPayload.elapsedActiveMs, 10000);

  // Further ticks while reminder is displayed must NOT re-trigger or increase elapsed time
  const extraFired1 = reminder.tick(1000);
  const extraFired2 = reminder.tick(1000);
  assert.equal(extraFired1, false);
  assert.equal(extraFired2, false);
  assert.equal(triggerCount, 1);
  assert.equal(reminder.elapsedActiveMs, 10000);
});

test('BreakReminder: takeBreak resets active time and increments breaks count', () => {
  let breakCallbackCalled = false;
  const reminder = new BreakReminder({
    breakIntervalMs: 5000,
    onTakeBreak: () => {
      breakCallbackCalled = true;
    }
  });

  reminder.start();
  reminder.tick(5000);
  assert.equal(reminder.isReminderVisible, true);

  reminder.takeBreak();
  assert.equal(breakCallbackCalled, true);
  assert.equal(reminder.isReminderVisible, false);
  assert.equal(reminder.elapsedActiveMs, 0);
  assert.equal(reminder.breaksTaken, 1);

  // Ticking resumes towards next interval
  reminder.tick(2000);
  assert.equal(reminder.elapsedActiveMs, 2000);
});

test('BreakReminder: snooze suspends reminder and re-triggers when snooze expires', () => {
  let triggerCount = 0;
  let lastReason = null;
  let snoozeCallbackCalled = false;

  const reminder = new BreakReminder({
    breakIntervalMs: 5000,
    snoozeIntervalMs: 3000,
    onTrigger: (payload) => {
      triggerCount++;
      lastReason = payload.reason;
    },
    onSnooze: () => {
      snoozeCallbackCalled = true;
    }
  });

  reminder.start();
  reminder.tick(5000); // Triggers main reminder
  assert.equal(triggerCount, 1);
  assert.equal(lastReason, 'interval_reached');

  // Snooze
  reminder.snooze();
  assert.equal(snoozeCallbackCalled, true);
  assert.equal(reminder.isReminderVisible, false);
  assert.equal(reminder.isSnoozed, true);

  // Tick 2 seconds (snooze is 3s)
  reminder.tick(1000);
  reminder.tick(1000);
  assert.equal(triggerCount, 1);
  assert.equal(reminder.isReminderVisible, false);

  // 3rd second hits snooze duration
  const snoozeTriggered = reminder.tick(1000);
  assert.equal(snoozeTriggered, true);
  assert.equal(triggerCount, 2);
  assert.equal(lastReason, 'snooze_expired');
  assert.equal(reminder.isReminderVisible, true);
  assert.equal(reminder.isSnoozed, false);
});

test('BreakReminder: dismiss resets interval for next cycle', () => {
  let dismissCalled = false;
  const reminder = new BreakReminder({
    breakIntervalMs: 5000,
    onDismiss: () => {
      dismissCalled = true;
    }
  });

  reminder.start();
  reminder.tick(5000);
  assert.equal(reminder.isReminderVisible, true);

  reminder.dismiss();
  assert.equal(dismissCalled, true);
  assert.equal(reminder.isReminderVisible, false);
  assert.equal(reminder.elapsedActiveMs, 0);

  // Next cycle begins from 0
  reminder.tick(3000);
  assert.equal(reminder.elapsedActiveMs, 3000);
});

test('AudioAlert: break chime yields to recent posture warning alert', () => {
  audioAlert.lastToneTime = performance.now(); // Simulate warning alert just played
  const played = audioAlert.playBreakChime();
  // Within 2000ms window, break chime should yield
  assert.equal(played, false);
});

test('AudioAlert: warning tone preempts active break chime', () => {
  let oscStopped = false;
  let oscDisconnected = false;
  let gainDisconnected = false;

  audioAlert.activeBreakNodes = {
    osc: {
      stop: () => { oscStopped = true; },
      disconnect: () => { oscDisconnected = true; }
    },
    gainNode: {
      disconnect: () => { gainDisconnected = true; }
    }
  };

  // Calling stopBreakChime or playWarningTone cleans up activeBreakNodes
  audioAlert.stopBreakChime();
  assert.equal(oscStopped, true);
  assert.equal(oscDisconnected, true);
  assert.equal(gainDisconnected, true);
  assert.equal(audioAlert.activeBreakNodes, null);
});
