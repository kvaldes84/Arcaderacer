import { ScreenManager } from './ui/ScreenManager.js';
import { CONFIG } from './config.js';

export function speedToDisplayMph(speed, unitsPerMile) {
  return Math.round(speed * 3600 / unitsPerMile * CONFIG.HUD.SPEED_DISPLAY_SCALE);
}

export class HUD {
  constructor() {
    const $ = id => document.getElementById(id);
    this.timer = $('timer');
    this.score = $('score');
    this.speed = $('speed');
    this.distance = $('distance');
    this.progress = $('progress');
    this.next = $('next-mile');
    this.popup = $('popup');
    this.modeIntro = $('mode-intro');
    this.modeIntroTimer = null;
    this.placement = $('placement-badge');
    this.placementPlace = $('rank-place');
    this.placementTotal = $('rank-total');
    this.toast = $('elimination-toast');
    this.jumpIndicator = $('jump-indicator');
    this.start = $('start');
    this.paused = $('paused');
    this.screens = new ScreenManager();
  }

  setMode(mode) {
    document.getElementById('game').classList.toggle('bump-jump-mode', mode === 'BUMP_JUMP');
    if (mode === 'BUMP_JUMP') this.setPlacement(0, 0);
  }

  updateBumpJump({ score, speed, distance, unitsPerMile, jumpStatus }) {
    const miles = distance / unitsPerMile;
    this.score.textContent = Math.floor(score).toString().padStart(6, '0');
    this.speed.textContent = speedToDisplayMph(speed, unitsPerMile);
    this.distance.textContent = Math.max(0, miles).toFixed(2);
    if (this.jumpIndicator && jumpStatus) {
      this.jumpIndicator.textContent = jumpStatus.label;
      this.jumpIndicator.dataset.state = jumpStatus.state;
    }
  }

  showBumpJumpOver(score, distance, record, reason = 'CRASH', actions = {}) {
    this.screens.showBumpJumpOver(score, distance, record, reason, actions);
  }

  update({ time, score, speed, distance, nextMarker, markerInterval, unitsPerMile }) {
    const miles = distance / unitsPerMile;
    this.timer.textContent = Math.max(0, time).toFixed(1);
    this.timer.classList.toggle('critical', time < 10);
    this.score.textContent = Math.floor(score).toString().padStart(6, '0');
    this.speed.textContent = speedToDisplayMph(speed, unitsPerMile);
    this.distance.textContent = Math.max(0, miles).toFixed(2);
    const progress = Math.max(0, Math.min(1, (miles - (nextMarker - 1) * markerInterval) / markerInterval));
    this.progress.style.width = (progress * 100) + '%';
    this.next.textContent = Math.max(0, nextMarker * markerInterval - miles).toFixed(2) + ' MI';
  }

  setPlacement(place, total, danger = false) {
    if (!place || !total) {
      this.placement.classList.add('hidden');
      return;
    }
    const mod100 = place % 100;
    const suffix = mod100 >= 11 && mod100 <= 13 ? 'TH' :
      place % 10 === 1 ? 'ST' : place % 10 === 2 ? 'ND' : place % 10 === 3 ? 'RD' : 'TH';
    this.placementPlace.textContent = place + suffix;
    this.placementTotal.textContent = '/' + total;
    this.placement.classList.remove('hidden');
    this.placement.classList.toggle('danger', danger);
  }

  showPopup(text) {
    this.popup.textContent = text;
    this.popup.classList.remove('show');
    void this.popup.offsetWidth;
    this.popup.classList.add('show');
  }

  showEliminationToast(text) {
    this.toast.textContent = text;
    this.toast.classList.remove('show');
    void this.toast.offsetWidth;
    this.toast.classList.add('show');
  }

  showStart() {
    this.hideModeIntro();
    this.screens.showTitle();
    this.setPlacement(0, 0);
  }

  showPaused() {
    this.screens.showPause();
  }

  hidePaused() {
    this.screens.hidePause();
  }

  showCountdown(heat, value, intro = '') {
    this.screens.showCountdown(heat, value, intro);
  }

  showModeIntro(message, durationMs = 4200) {
    if (!this.modeIntro || !message) return;
    clearTimeout(this.modeIntroTimer);
    this.modeIntro.textContent = message;
    this.modeIntro.classList.remove('hidden', 'show');
    void this.modeIntro.offsetWidth;
    this.modeIntro.classList.add('show');
    this.modeIntroTimer = setTimeout(() => {
      this.modeIntro.classList.remove('show');
      this.modeIntro.classList.add('hidden');
      this.modeIntroTimer = null;
    }, durationMs);
  }

  hideModeIntro() {
    clearTimeout(this.modeIntroTimer);
    if (this.modeIntro) {
      this.modeIntro.classList.remove('show');
      this.modeIntro.classList.add('hidden');
    }
    this.modeIntroTimer = null;
  }

  updateCountdown(value) {
    this.screens.updateCountdown(value);
  }

  showCupEvent(title, subtitle, options = {}) {
    this.screens.showEvent(title, subtitle, options);
  }

  enableCupEventButton(text) {
    this.screens.enableEventButton(text);
  }

  showHeatRanking(result, standings, onNext, onMainMenu) {
    this.screens.showRanking(result, standings, onNext, onMainMenu);
  }

  showCupPoints(standings, heatNumber, onNext, onMainMenu) {
    this.screens.showCupPoints(standings, heatNumber, onNext, onMainMenu);
  }

  showFinalResult(finalResult, record, actions = {}) {
    this.screens.showFinalResult(finalResult, record, actions);
  }

  showGameOver(score, distance, record, actions = {}) {
    this.screens.showEndlessOver(score, distance, record, actions);
  }

  setLeaderboardStatus(status) {
    this.screens.setLeaderboardStatus(status);
  }

  hideScreens() {
    this.hideModeIntro();
    this.screens.hideAll();
  }
}
