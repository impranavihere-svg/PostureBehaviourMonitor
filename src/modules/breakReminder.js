/**
 * Smart Break Reminder Module
 * Tracks continuous active monitoring duration and prompts the user to take a break.
 * Integrates directly with the 1-second session clock, without standalone interval timers
 * or running inside the MediaPipe animation frame loop.
 */
import { POSTURE_CONFIG } from '../config/postureConfig.js';

export class BreakReminder {
  /**
   * @param {object} [options]
   * @param {number} [options.breakIntervalMs] Break interval in milliseconds (default: 30 minutes)
   * @param {number} [options.snoozeIntervalMs] Snooze duration in milliseconds (default: 5 minutes)
   * @param {function} [options.onTrigger] Callback when break reminder is triggered
   * @param {function} [options.onDismiss] Callback when reminder is dismissed
   * @param {function} [options.onTakeBreak] Callback when user takes a break
   * @param {function} [options.onSnooze] Callback when reminder is snoozed
   */
  constructor(options = {}) {
    const config = POSTURE_CONFIG?.breakReminder || {};
    this.breakIntervalMs = typeof options.breakIntervalMs === 'number' && options.breakIntervalMs > 0
      ? options.breakIntervalMs
      : (config.breakIntervalMs || 30 * 60 * 1000);

    this.snoozeIntervalMs = typeof options.snoozeIntervalMs === 'number' && options.snoozeIntervalMs > 0
      ? options.snoozeIntervalMs
      : (config.snoozeIntervalMs || 5 * 60 * 1000);

    this.onTrigger = options.onTrigger || null;
    this.onDismiss = options.onDismiss || null;
    this.onTakeBreak = options.onTakeBreak || null;
    this.onSnooze = options.onSnooze || null;

    this.isActive = false;
    this.isPaused = false;
    this.elapsedActiveMs = 0;
    this.isReminderVisible = false;
    this.isSnoozed = false;
    this.snoozeElapsedMs = 0;
    this.breaksTaken = 0;
  }

  /**
   * Starts tracking active monitoring time for the break reminder.
   */
  start() {
    this.isActive = true;
    this.isPaused = false;
    this.elapsedActiveMs = 0;
    this.isReminderVisible = false;
    this.isSnoozed = false;
    this.snoozeElapsedMs = 0;
  }

  /**
   * Stops tracking when the monitoring session ends.
   */
  stop() {
    this.isActive = false;
    this.isPaused = false;
    this.isReminderVisible = false;
    this.isSnoozed = false;
  }

  /**
   * Pauses active time accumulation (e.g., during posture calibration or tab hidden).
   */
  pause() {
    this.isPaused = true;
  }

  /**
   * Resumes active time accumulation if monitoring is active.
   */
  resume() {
    if (this.isActive) {
      this.isPaused = false;
    }
  }

  /**
   * Ticks elapsed time by deltaMs (called once per second from main.js sessionTimerInterval).
   * @param {number} deltaMs Default 1000ms
   * @returns {boolean} Whether a reminder trigger occurred
   */
  tick(deltaMs = 1000) {
    if (!this.isActive || this.isPaused) {
      return false;
    }

    // Do not accumulate or re-trigger while the notification is already displayed
    if (this.isReminderVisible) {
      return false;
    }

    if (this.isSnoozed) {
      this.snoozeElapsedMs += deltaMs;
      if (this.snoozeElapsedMs >= this.snoozeIntervalMs) {
        this.isSnoozed = false;
        this.snoozeElapsedMs = 0;
        this.trigger('snooze_expired');
        return true;
      }
      return false;
    }

    this.elapsedActiveMs += deltaMs;
    if (this.elapsedActiveMs >= this.breakIntervalMs) {
      this.trigger('interval_reached');
      return true;
    }

    return false;
  }

  /**
   * Triggers the break reminder notification.
   * @param {'interval_reached'|'snooze_expired'|'manual'} reason
   * @returns {boolean}
   */
  trigger(reason = 'interval_reached') {
    if (this.isReminderVisible) {
      return false;
    }

    this.isReminderVisible = true;

    if (typeof this.onTrigger === 'function') {
      this.onTrigger({
        elapsedActiveMs: this.elapsedActiveMs,
        breakIntervalMs: this.breakIntervalMs,
        snoozeIntervalMs: this.snoozeIntervalMs,
        breaksTaken: this.breaksTaken,
        reason
      });
    }

    return true;
  }

  /**
   * User action: Take a break. Resets accumulated active time and increments break count.
   */
  takeBreak() {
    this.isReminderVisible = false;
    this.isSnoozed = false;
    this.elapsedActiveMs = 0;
    this.snoozeElapsedMs = 0;
    this.breaksTaken++;

    if (typeof this.onTakeBreak === 'function') {
      this.onTakeBreak({ breaksTaken: this.breaksTaken });
    }

    return true;
  }

  /**
   * User action: Snooze the reminder for 5 minutes (or custom snooze duration).
   * @param {number} [snoozeDurationMs]
   */
  snooze(snoozeDurationMs) {
    if (typeof snoozeDurationMs === 'number' && snoozeDurationMs > 0) {
      this.snoozeIntervalMs = snoozeDurationMs;
    }

    this.isReminderVisible = false;
    this.isSnoozed = true;
    this.snoozeElapsedMs = 0;

    if (typeof this.onSnooze === 'function') {
      this.onSnooze({ snoozeIntervalMs: this.snoozeIntervalMs });
    }

    return true;
  }

  /**
   * User action: Dismiss the reminder. Resets the interval for the next cycle.
   */
  dismiss() {
    this.isReminderVisible = false;
    this.isSnoozed = false;
    this.elapsedActiveMs = 0;
    this.snoozeElapsedMs = 0;

    if (typeof this.onDismiss === 'function') {
      this.onDismiss();
    }

    return true;
  }

  /**
   * Handles browser tab visibility changes safely.
   * Pauses active time accumulation when hidden to prevent time drift.
   * @param {boolean} isHidden
   */
  handleVisibilityChange(isHidden) {
    if (!this.isActive) return;
    if (isHidden) {
      this.pause();
    } else {
      this.resume();
    }
  }

  /**
   * Updates the break interval dynamically.
   * @param {number} ms
   */
  setBreakIntervalMs(ms) {
    if (typeof ms === 'number' && ms > 0) {
      this.breakIntervalMs = ms;
    }
  }

  /**
   * Updates the snooze interval dynamically.
   * @param {number} ms
   */
  setSnoozeIntervalMs(ms) {
    if (typeof ms === 'number' && ms > 0) {
      this.snoozeIntervalMs = ms;
    }
  }

  /**
   * Returns current internal state snapshot for debugging and testing.
   */
  getState() {
    return {
      isActive: this.isActive,
      isPaused: this.isPaused,
      isReminderVisible: this.isReminderVisible,
      isSnoozed: this.isSnoozed,
      elapsedActiveMs: this.elapsedActiveMs,
      breakIntervalMs: this.breakIntervalMs,
      snoozeIntervalMs: this.snoozeIntervalMs,
      snoozeElapsedMs: this.snoozeElapsedMs,
      breaksTaken: this.breaksTaken
    };
  }
}

export const breakReminder = new BreakReminder();
