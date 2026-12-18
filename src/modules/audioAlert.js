/**
 * Audio Alert Module using native browser Web Audio API.
 * Generates a short, non-jarring warning tone without requiring external audio files.
 */
import { POSTURE_CONFIG } from '../config/postureConfig.js';

class AudioAlertManager {
  constructor() {
    this.audioCtx = null;
    this.lastToneTime = 0;
    this.isAudioUnlocked = false;
    this.activeBreakNodes = null;
  }

  /**
   * Initializes or resumes the AudioContext on user interaction (e.g. clicking Start Monitoring)
   * to satisfy browser autoplay policy requirements.
   */
  async ensureAudioContext() {
    try {
      if (!this.audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }

      if (this.audioCtx && this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }
      this.isAudioUnlocked = true;
    } catch (err) {
      console.warn('Could not initialize AudioContext:', err);
    }
  }

  /**
   * Plays a pleasant dual-frequency warning tone if not in cooldown.
   * Preempts and stops any active break chime to strictly prioritize posture warning alerts.
   * @param {boolean} force Bypass cooldown if true
   * @returns {boolean} Whether the tone was successfully played
   */
  playWarningTone(force = false) {
    // Immediately stop any ongoing break chime to prioritize warning tone
    this.stopBreakChime();

    const now = performance.now();
    if (!force && (now - this.lastToneTime < POSTURE_CONFIG.alertCooldownMs)) {
      return false; // Still within cooldown window
    }

    if (!this.audioCtx) {
      this.ensureAudioContext();
    }

    if (!this.audioCtx) return false;

    try {
      // Resume if needed
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      const currentTime = this.audioCtx.currentTime;

      // Create oscillator and gain node for envelope control
      const osc = this.audioCtx.createOscillator();
      const gainNode = this.audioCtx.createGain();

      osc.type = 'sine';
      // First note: 520 Hz (approx C5)
      osc.frequency.setValueAtTime(520, currentTime);
      // Second note: 660 Hz (approx E5) after 120ms
      osc.frequency.setValueAtTime(660, currentTime + 0.12);

      // Volume envelope: smooth attack & decay to prevent audio pops/clicks
      gainNode.gain.setValueAtTime(0.0001, currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.18, currentTime + 0.02);
      gainNode.gain.setValueAtTime(0.18, currentTime + 0.20);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, currentTime + 0.32);

      osc.connect(gainNode);
      gainNode.connect(this.audioCtx.destination);

      osc.start(currentTime);
      osc.stop(currentTime + 0.33);

      this.lastToneTime = now;
      return true;
    } catch (err) {
      console.warn('Audio playback encountered an error:', err);
      return false;
    }
  }

  /**
   * Plays a gentle, pleasant 3-note ascending chime for smart break reminders.
   * Distinct from the posture warning tone (softer volume envelope and harmonic progression).
   * Yields to posture warnings if one occurred recently and prevents audio overlap.
   * @returns {boolean} Whether the chime was successfully played
   */
  playBreakChime() {
    const now = performance.now();
    // Prioritize posture warnings: if a warning tone played within the last 2000ms, yield
    if (now - this.lastToneTime < 2000) {
      return false;
    }

    if (!this.audioCtx) {
      this.ensureAudioContext();
    }

    if (!this.audioCtx) return false;

    try {
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      // Stop any existing break chime before starting a new one
      this.stopBreakChime();

      const currentTime = this.audioCtx.currentTime;

      // 3 gentle ascending notes: C5 (523.25 Hz) -> E5 (659.25 Hz) -> G5 (783.99 Hz)
      const osc = this.audioCtx.createOscillator();
      const gainNode = this.audioCtx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, currentTime);
      osc.frequency.setValueAtTime(659.25, currentTime + 0.14);
      osc.frequency.setValueAtTime(783.99, currentTime + 0.28);

      // Soft volume envelope (max gain 0.10 compared to warning's 0.18)
      gainNode.gain.setValueAtTime(0.0001, currentTime);
      gainNode.gain.exponentialRampToValueAtTime(0.10, currentTime + 0.03);
      gainNode.gain.setValueAtTime(0.10, currentTime + 0.35);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, currentTime + 0.55);

      osc.connect(gainNode);
      gainNode.connect(this.audioCtx.destination);

      osc.start(currentTime);
      osc.stop(currentTime + 0.56);

      this.activeBreakNodes = { osc, gainNode };

      osc.onended = () => {
        if (this.activeBreakNodes && this.activeBreakNodes.osc === osc) {
          this.activeBreakNodes = null;
        }
      };

      return true;
    } catch (err) {
      console.warn('Break chime playback error:', err);
      return false;
    }
  }

  /**
   * Immediately stops any ongoing break chime.
   */
  stopBreakChime() {
    if (this.activeBreakNodes) {
      try {
        this.activeBreakNodes.osc.stop();
        this.activeBreakNodes.osc.disconnect();
        this.activeBreakNodes.gainNode.disconnect();
      } catch (e) {
        // Ignored if already ended
      }
      this.activeBreakNodes = null;
    }
  }

  /**
   * Resets the tone cooldown timer.
   */
  resetCooldown() {
    this.lastToneTime = 0;
  }
}

export const audioAlert = new AudioAlertManager();
