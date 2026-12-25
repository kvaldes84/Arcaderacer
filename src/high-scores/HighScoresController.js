import { HIGH_SCORE_MODES } from './modes.js';
import { HighScoresService } from './HighScoresService.js';

const $ = id => document.getElementById(id);
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export class HighScoresController {
  constructor(service = new HighScoresService()) {
    this.service = service;
    this.active = false;
    this.initialsOpen = false;
    this.initials = [0, 0, 0];
    this.activeLetter = 0;
    this.pendingRun = null;
    this.initialsReturnScreen = null;
    this.boardReturnScreen = 'start';
    this.onRunStatusChange = null;
    try { this.highlightedId = localStorage.getItem('neon-run-high-score-last-entry') || null; }
    catch { this.highlightedId = null; }
    this.statusText = '';
    this.populateModes();
    this.bind();
  }

  bindTouchButton(id, action) {
    const button = $(id);
    button.addEventListener('click', action);
    button.addEventListener('touchend', event => {
      event.preventDefault();
      action();
    }, { passive: false });
  }

  populateModes() {
    const select = $('high-score-mode');
    select.replaceChildren();
    for (const mode of HIGH_SCORE_MODES) {
      const option = document.createElement('option');
      option.value = mode.id;
      option.textContent = mode.label;
      select.append(option);
    }
  }

  bind() {
    $('high-score-mode').addEventListener('change', () => this.renderBoard());
    this.bindTouchButton('high-score-letter-previous', () => this.cycleLetter(-1));
    this.bindTouchButton('high-score-letter-next', () => this.cycleLetter(1));
    this.bindTouchButton('high-score-initials-confirm', () => this.confirmLetter());
    this.bindTouchButton('high-score-initials-cancel', () => this.cancelInitials());
    window.addEventListener('keydown', event => {
      if (!this.initialsOpen) return;
      if (event.code === 'ArrowLeft') { event.preventDefault(); this.cycleLetter(-1); }
      else if (event.code === 'ArrowRight') { event.preventDefault(); this.cycleLetter(1); }
      else if (event.code === 'Enter' || event.code === 'NumpadEnter') {
        event.preventDefault(); this.confirmLetter();
      } else if (event.code === 'Escape' || event.code === 'Backspace') {
        event.preventDefault(); this.cancelInitials();
      }
    });
  }

  get isOpen() { return this.active; }
  get isInitialsOpen() { return this.initialsOpen; }

  open() {
    this.boardReturnScreen = ['results-screen', 'start'].find(id =>
      !$(id).classList.contains('hidden')
    ) || 'start';
    this.active = true;
    $(this.boardReturnScreen).classList.add('hidden');
    $('high-scores').classList.remove('hidden');
    this.render();
    // The menu is usable immediately. Network refresh and queue retries never
    // hold up the screen or any game state.
    void this.refresh();
  }

  close() {
    if (this.initialsOpen) return this.cancelInitials();
    this.active = false;
    $('high-scores').classList.add('hidden');
    const returnScreen = this.boardReturnScreen || 'start';
    $(returnScreen).classList.remove('hidden');
    const returnControl = returnScreen === 'results-screen'
      ? $('results-high-scores') : $('high-scores-button');
    returnControl.focus?.({ preventScroll: true });
  }

  async refresh() {
    const result = await this.service.fetchBoards();
    this.render(result);
    if (result.configured) {
      const retry = await this.service.retryQueued();
      if (retry.accepted > 0) {
        this.highlightEntry(retry.entries[retry.entries.length - 1]);
        this.statusText = retry.accepted + ' QUEUED SCORE' + (retry.accepted === 1 ? '' : 'S') + ' SUBMITTED';
        if (this.boardReturnScreen === 'results-screen') {
          this.onRunStatusChange?.({
            state: 'accepted',
            message: retry.accepted + ' QUEUED SCORE' + (retry.accepted === 1 ? '' : 'S') + ' SUBMITTED'
          });
        }
        this.render();
      }
    }
  }

  render(result = null) {
    const cache = this.service.getCache();
    const boards = result?.boards || cache?.boards || this.service.getBoards();
    const configured = result ? result.configured : this.service.configured;
    const available = result ? result.available : !!cache;
    let message = this.statusText;
    if (!message) {
      if (!configured) message = 'GLOBAL SCORES UNAVAILABLE';
      else if (available && result?.cached) message = 'CACHED GLOBAL SCORES';
      else if (available) message = 'GLOBAL LEADERBOARD';
      else if (cache) message = 'OFFLINE · SHOWING CACHED SCORES';
      else message = 'GLOBAL SCORES UNAVAILABLE';
    }
    $('high-scores-status').textContent = message;
    $('high-scores-status').classList.toggle('unavailable', !configured || (!available && !cache));
    this.renderBoard(boards);
  }

  highlightEntry(entry) {
    if (!entry || entry.id == null) return;
    this.highlightedId = String(entry.id);
    try { localStorage.setItem('neon-run-high-score-last-entry', this.highlightedId); } catch {}
  }

  renderBoard(boards = null) {
    const modeId = $('high-score-mode').value || HIGH_SCORE_MODES[0].id;
    const entries = (boards || this.service.getBoards())[modeId] || [];
    const table = $('high-scores-table');
    table.replaceChildren();
    const head = document.createElement('thead');
    const header = document.createElement('tr');
    for (const label of ['RANK', 'INITIALS', 'DATE', 'SCORE']) {
      const th = document.createElement('th');
      th.textContent = label;
      header.append(th);
    }
    head.append(header);
    const body = document.createElement('tbody');
    entries.forEach((entry, index) => {
      const tr = document.createElement('tr');
      if (entry.id != null && String(entry.id) === String(this.highlightedId)) tr.classList.add('new-entry');
      const values = [
        String(index + 1).padStart(2, '0'),
        entry.initials,
        String(entry.date).slice(0, 10),
        Number(entry.score).toLocaleString()
      ];
      values.forEach(value => {
        const td = document.createElement('td');
        td.textContent = value;
        tr.append(td);
      });
      body.append(tr);
    });
    if (!entries.length) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 4;
      td.className = 'high-scores-empty';
      td.textContent = 'NO SCORES YET';
      tr.append(td);
      body.append(tr);
    }
    table.append(head, body);
  }

  publishRunStatus(state, message) {
    const status = { state, message };
    this.onRunStatusChange?.(status);
    this.showToast(message);
  }

  offerRun(run) {
    if (!run) return;
    if (!this.service.configured) {
      this.publishRunStatus('unavailable', 'GLOBAL LEADERBOARD UNAVAILABLE');
      return;
    }
    if (!this.service.isValidRun(run)) {
      this.publishRunStatus('rejected', 'SCORE COULD NOT BE VERIFIED');
      return;
    }
    if (!this.service.qualifies(run.mode, run.score, run.distanceMeters)) {
      this.publishRunStatus('not-qualified', 'NOT IN THE TOP 10');
      return;
    }
    this.pendingRun = {
      mode: run.mode,
      score: Math.floor(run.score),
      distanceMeters: Math.max(0, Math.floor(run.distanceMeters || 0))
    };
    this.initials = [0, 0, 0];
    this.activeLetter = 0;
    this.initialsReturnScreen = ['results-screen', 'cup-screen'].find(id =>
      !$(id).classList.contains('hidden')
    ) || 'start';
    $(this.initialsReturnScreen).classList.add('hidden');
    this.publishRunStatus('entry', 'TOP 10 QUALIFIED · ENTER INITIALS');
    this.initialsOpen = true;
    $('high-score-initials').classList.remove('hidden');
    this.renderInitials();
    $('high-score-letter-previous').focus?.({ preventScroll: true });
  }

  renderInitials() {
    for (let i = 0; i < 3; i++) {
      const box = $('high-score-initial-' + i);
      box.textContent = LETTERS[this.initials[i]];
      box.classList.toggle('selected', i === this.activeLetter);
    }
    const mode = HIGH_SCORE_MODES.find(item => item.id === this.pendingRun?.mode);
    $('high-score-entry-mode').textContent = mode?.label || 'HIGH SCORE';
    $('high-score-entry-score').textContent = Number(this.pendingRun?.score || 0).toLocaleString();
    $('high-score-entry-instructions').textContent =
      'SELECT LETTER ' + (this.activeLetter + 1) + ' OF 3 · CONFIRM TO ADVANCE';
  }

  cycleLetter(direction) {
    if (!this.initialsOpen) return;
    this.initials[this.activeLetter] =
      (this.initials[this.activeLetter] + direction + LETTERS.length) % LETTERS.length;
    this.renderInitials();
  }

  confirmLetter() {
    if (!this.initialsOpen) return;
    if (this.activeLetter < 2) {
      this.activeLetter++;
      this.renderInitials();
      return;
    }
    this.submitInitials();
  }

  cancelInitials() {
    if (!this.initialsOpen) return;
    this.initialsOpen = false;
    $('high-score-initials').classList.add('hidden');
    if (this.initialsReturnScreen) $(this.initialsReturnScreen).classList.remove('hidden');
    this.initialsReturnScreen = null;
    this.pendingRun = null;
    this.publishRunStatus('cancelled', 'ENTRY CANCELLED · SCORE NOT SUBMITTED');
  }

  submitInitials() {
    if (!this.initialsOpen || !this.pendingRun) return;
    const entry = { ...this.pendingRun, initials: this.initials.map(index => LETTERS[index]).join('') };
    this.service.queueSubmission(entry);
    this.initialsOpen = false;
    $('high-score-initials').classList.add('hidden');
    if (this.initialsReturnScreen) $(this.initialsReturnScreen).classList.remove('hidden');
    this.initialsReturnScreen = null;
    this.pendingRun = null;
    this.publishRunStatus('queued', 'SCORE QUEUED · SUBMITTING');
    // Submit in the background after the entry is safely queued locally.
    void this.service.retryQueued({ force: true }).then(result => {
      const accepted = result.entries.find(item =>
        item.mode === entry.mode && item.initials === entry.initials && item.score === entry.score
      );
      const queued = this.service.readQueue().some(item =>
        item.mode === entry.mode && item.initials === entry.initials && item.score === entry.score
      );
      if (accepted) {
        this.highlightEntry(accepted);
        this.publishRunStatus('accepted', 'GLOBAL SCORE SAVED');
      } else if (queued) {
        this.publishRunStatus('queued', 'SCORE QUEUED · WILL RETRY');
      } else {
        this.publishRunStatus('rejected', 'SCORE NOT ACCEPTED');
      }
    });
  }

  handleControllerAction(action) {
    if (!this.initialsOpen) return false;
    if (action.type === 'navigate' && action.direction === 'left') this.cycleLetter(-1);
    else if (action.type === 'navigate' && action.direction === 'right') this.cycleLetter(1);
    else if (action.type === 'confirm') this.confirmLetter();
    else if (action.type === 'back') this.cancelInitials();
    else return false;
    return true;
  }

  showToast(message) {
    this.statusText = message;
    const toast = $('high-score-toast');
    toast.textContent = message;
    toast.classList.add('show');
    clearTimeout(this.toastTimeout);
    this.toastTimeout = setTimeout(() => {
      toast.classList.remove('show');
      this.statusText = '';
      if (this.active) this.render();
    }, 2800);
  }
}
