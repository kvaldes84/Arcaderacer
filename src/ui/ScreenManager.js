import { createTable, ordinal } from './tables.js';
import { RULESET } from '../rules/ruleset.js';

export class ScreenManager {
  constructor() {
    const $ = id => document.getElementById(id);
    this.start = $('start');
    this.paused = $('paused');
    this.over = $('over');
    this.bumpJumpOver = $('bump-jump-over');
    this.countdown = $('cup-countdown');
    this.countdownLabel = $('cup-countdown-label');
    this.countdownValue = $('countdown-value');
    this.countdownTip = $('cup-countdown-tip');
    this.cup = $('cup-screen');
    this.kicker = $('cup-screen-kicker');
    this.title = $('cup-screen-title');
    this.subtitle = $('cup-screen-subtitle');
    this.content = $('cup-screen-content');
    this.next = $('cup-screen-next');
    this.nextHandler = null;
    this.next.addEventListener('click', () => {
      if (!this.next.disabled && this.nextHandler) this.nextHandler();
    });
  }

  hideAll() {
    for (const element of [this.start, this.paused, this.over, this.bumpJumpOver, this.countdown, this.cup]) {
      element.classList.add('hidden');
    }
  }

  showTitle() {
    this.hideAll();
    this.start.classList.remove('hidden');
  }

  showPause() {
    this.paused.classList.remove('hidden');
  }

  hidePause() {
    this.paused.classList.add('hidden');
  }

  showCountdown(heat, value, intro = '') {
    this.hideAll();
    this.countdownLabel.textContent = 'HEAT ' + heat + ' / ' + RULESET.heats;
    this.countdownValue.textContent = value;
    if (this.countdownTip) {
      this.countdownTip.textContent = intro;
      this.countdownTip.classList.toggle('hidden', !intro);
    }
    this.countdown.classList.remove('hidden');
  }

  updateCountdown(value) {
    this.countdownValue.textContent = value;
  }

  showEvent(title, subtitle, options = {}) {
    this.hideAll();
    this.kicker.textContent = options.kicker || 'ELIMINATION CUP';
    this.title.textContent = title;
    this.subtitle.textContent = subtitle || '';
    this.content.replaceChildren();
    this.nextHandler = options.onContinue || null;
    this.next.textContent = options.buttonText || 'CONTINUE';
    this.next.disabled = options.buttonEnabled === false;
    this.next.classList.toggle('hidden', options.showButton === false);
    this.cup.classList.remove('hidden');
  }

  enableEventButton(text = 'CONTINUE') {
    this.next.textContent = text;
    this.next.disabled = false;
    this.next.classList.remove('hidden');
  }

  showRanking(result, onNext) {
    const rows = result.order.map(entry => ({
      cells: [
        ordinal(entry.place),
        entry.name,
        entry.cause === 'WIN' ? 'WIN' :
          entry.cause === 'TIME' ? 'TIME' :
            'OUT at mile ' + (entry.marker || 0)
      ],
      highlight: entry.id === 'player'
    }));
    this.showEvent('HEAT ' + result.heat + ' RANKING', 'Final order for this heat.', {
      kicker: 'ELIMINATION CUP',
      buttonText: 'NEXT',
      onContinue: onNext,
      buttonEnabled: true
    });
    this.content.append(createTable(['PLACE', 'RACER', 'RESULT'], rows));
  }

  showCupPoints(standings, heatNumber, onNext) {
    const rows = standings.map((entry, index) => ({
      cells: [
        ordinal(index + 1),
        entry.name,
        entry.heatPoints[0] || 0,
        entry.heatPoints[1] || 0,
        entry.heatPoints[2] || 0,
        entry.total
      ],
      highlight: entry.id === 'player'
    }));
    this.showEvent('CUP POINTS', 'After heat ' + heatNumber + ' of ' + RULESET.heats + '.', {
      kicker: 'CUMULATIVE STANDINGS',
      buttonText: 'NEXT',
      onContinue: onNext,
      buttonEnabled: true
    });
    this.content.append(createTable(['PLACE', 'RACER', 'H1', 'H2', 'H3', 'TOTAL'], rows));
  }

  showFinalResult(standings, playerPlace, onPlayAgain) {
    const place = ordinal(playerPlace).toLowerCase();
    const message = playerPlace <= 2
      ? 'Congratulations! You got ' + place + ' place!'
      : 'You got ' + place + ' place. Better luck next time!';
    const rows = standings.map((entry, index) => ({
      cells: [ordinal(index + 1), entry.name, entry.total],
      highlight: entry.id === 'player'
    }));
    this.showEvent('Final Result:', message, {
      kicker: 'ELIMINATION CUP COMPLETE',
      buttonText: 'Play again',
      onContinue: onPlayAgain,
      buttonEnabled: true
    });
    this.content.append(createTable(['PLACE', 'RACER', 'POINTS'], rows));
  }

  showBumpJumpOver() {
    this.hideAll();
    this.bumpJumpOver.classList.remove('hidden');
  }

  showEndlessOver() {
    this.over.classList.remove('hidden');
  }

  hideEndlessOver() {
    this.over.classList.add('hidden');
  }
}
