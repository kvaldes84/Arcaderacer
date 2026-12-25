import { createTable, ordinal } from './tables.js';
import { RULESET } from '../rules/ruleset.js';

export class ScreenManager {
  constructor() {
    const $ = id => document.getElementById(id);
    this.start = $('start');
    this.paused = $('paused');
    this.results = $('results-screen');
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
    this.cupMenu = $('cup-screen-menu');
    this.cupMenuHandler = null;
    this.resultKicker = $('results-kicker');
    this.resultTitle = $('results-title');
    this.resultSubtitle = $('results-subtitle');
    this.resultMetrics = $('results-metrics');
    this.resultContent = $('results-content');
    this.resultPersonalBest = $('results-personal-best');
    this.resultLeaderboard = $('results-leaderboard-status');
    this.resultPrimary = $('results-primary');
    this.resultSecondary = $('results-secondary');
    this.resultHighScores = $('results-high-scores');
    this.resultHandlers = { primary: null, secondary: null, highScores: null };

    this.next.addEventListener('click', () => {
      if (!this.next.disabled && this.nextHandler) this.nextHandler();
    });
    this.cupMenu.addEventListener('click', () => this.cupMenuHandler?.());
    this.resultPrimary.addEventListener('click', () => this.resultHandlers.primary?.());
    this.resultSecondary.addEventListener('click', () => this.resultHandlers.secondary?.());
    this.resultHighScores.addEventListener('click', () => this.resultHandlers.highScores?.());
  }

  hideAll() {
    for (const element of [this.start, this.paused, this.results, this.countdown, this.cup]) {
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
    this.cupMenuHandler = options.onMainMenu || null;
    this.next.textContent = options.buttonText || 'CONTINUE';
    this.next.disabled = options.buttonEnabled === false;
    this.next.classList.toggle('hidden', options.showButton === false);
    this.cupMenu.classList.toggle('hidden', !this.cupMenuHandler);
    this.cup.classList.remove('hidden');
  }

  enableEventButton(text = 'CONTINUE') {
    this.next.textContent = text;
    this.next.disabled = false;
    this.next.classList.remove('hidden');
  }

  showRanking(result, standings, onNext, onMainMenu) {
    const standingById = new Map(standings.map(entry => [entry.id, entry]));
    const rows = result.order.map(entry => {
      const standing = standingById.get(entry.id);
      return {
        cells: [
          ordinal(entry.place),
          entry.name,
          entry.cause === 'WIN' ? 'WIN' :
            entry.cause === 'TIME' ? 'TIME' :
              'OUT at mile ' + (entry.marker || 0),
          standing?.heatPoints[result.heat - 1] || 0,
          standing?.total || 0
        ],
        highlight: entry.id === 'player'
      };
    });
    this.showEvent('HEAT ' + result.heat + ' RESULTS', 'Finish order and cumulative championship points.', {
      kicker: 'ELIMINATION CUP',
      buttonText: 'NEXT HEAT',
      onContinue: onNext,
      onMainMenu,
      buttonEnabled: true
    });
    this.content.append(createTable(['PLACE', 'RACER', 'RESULT', 'HEAT PTS', 'CUP TOTAL'], rows));
  }

  showCupPoints(standings, heatNumber, onNext, onMainMenu) {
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
      onMainMenu,
      buttonEnabled: true
    });
    this.content.append(createTable(['PLACE', 'RACER', 'H1', 'H2', 'H3', 'TOTAL'], rows));
  }

  appendResultSection(title, table) {
    const section = document.createElement('section');
    section.className = 'results-table-section';
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.append(heading, table);
    this.resultContent.append(section);
  }

  showResults(options) {
    this.hideAll();
    this.resultKicker.textContent = options.kicker;
    this.resultTitle.textContent = options.title;
    this.resultSubtitle.textContent = options.subtitle || '';
    this.resultMetrics.replaceChildren();
    for (const metric of options.metrics || []) {
      const item = document.createElement('div');
      item.className = 'results-metric';
      const label = document.createElement('small');
      label.textContent = metric.label;
      const value = document.createElement('strong');
      value.textContent = String(metric.value);
      item.append(label, value);
      this.resultMetrics.append(item);
    }
    this.resultContent.replaceChildren();
    if (options.content) this.resultContent.append(options.content);
    this.resultPersonalBest.textContent = options.personalBest || '';
    this.resultLeaderboard.textContent = options.leaderboardStatus || 'CHECKING LEADERBOARD STATUS…';
    this.resultLeaderboard.dataset.state = 'pending';
    this.resultHandlers = {
      primary: options.onPrimary || null,
      secondary: options.onSecondary || null,
      highScores: options.onHighScores || null
    };
    this.resultPrimary.textContent = options.primaryText || 'PLAY AGAIN';
    this.resultSecondary.textContent = options.secondaryText || 'MAIN MENU';
    this.resultHighScores.textContent = 'HIGH SCORES';
    this.results.classList.remove('hidden');
  }

  setLeaderboardStatus(status) {
    const value = typeof status === 'string' ? { message: status, state: 'info' } : (status || {});
    this.resultLeaderboard.textContent = value.message || '';
    this.resultLeaderboard.dataset.state = value.state || 'info';
  }

  showFinalResult(finalResult, record, actions = {}) {
    const player = finalResult.standings.find(entry => entry.id === 'player');
    const heatRows = (finalResult.heats || []).map(heat => {
      const result = heat.result.order.find(entry => entry.id === 'player');
      return {
        cells: ['HEAT ' + heat.heat, result ? ordinal(result.place) : '—', heat.points.player || 0],
        highlight: true
      };
    });
    const standingsRows = finalResult.standings.map((entry, index) => ({
      cells: [ordinal(index + 1), entry.name, entry.total],
      highlight: entry.id === 'player'
    }));
    const heatTable = createTable(['HEAT', 'PLACE', 'POINTS'], heatRows);
    const standingsTable = createTable(['PLACE', 'RACER', 'POINTS'], standingsRows);
    this.showResults({
      kicker: 'ELIMINATION CUP · CHAMPIONSHIP COMPLETE',
      title: ordinal(finalResult.playerPlace) + ' PLACE',
      subtitle: 'Your three-heat championship result.',
      metrics: [
        { label: 'TOTAL CUP POINTS', value: player?.total ?? 0 },
        { label: 'BEST CUP SCORE', value: record.best }
      ],
      personalBest: record.isNewBest ? 'NEW PERSONAL BEST' : 'PERSONAL BEST',
      primaryText: 'PLAY AGAIN',
      secondaryText: 'MAIN MENU',
      onPrimary: actions.onReplay,
      onSecondary: actions.onMainMenu,
      onHighScores: actions.onHighScores
    });
    this.appendResultSection('YOUR HEATS', heatTable);
    this.appendResultSection('FINAL STANDINGS', standingsTable);
  }

  showEndlessOver(score, distance, record, actions = {}) {
    this.showResults({
      kicker: 'ENDLESS · SCORE ATTACK',
      title: 'TIME’S UP',
      subtitle: 'Your run is complete.',
      metrics: [
        { label: 'FINAL SCORE', value: Math.floor(score).toLocaleString() },
        { label: 'DISTANCE', value: distance.toFixed(2) + ' MI' },
        { label: 'PERSONAL BEST', value: record.best.toLocaleString() }
      ],
      personalBest: record.isNewBest ? 'NEW PERSONAL BEST' : 'PERSONAL BEST HELD',
      primaryText: 'DRIVE AGAIN',
      secondaryText: 'MAIN MENU',
      onPrimary: actions.onReplay,
      onSecondary: actions.onMainMenu,
      onHighScores: actions.onHighScores
    });
  }

  showBumpJumpOver(score, distance, record, reason = 'CRASH', actions = {}) {
    const cause = reason === 'RAIL' ? 'RAIL CRASH' : reason === 'SEMI' ? 'SEMI IMPACT' :
      reason === 'DEBRIS' ? 'DEBRIS HIT' : 'RUN OVER';
    this.showResults({
      kicker: 'BUMP & JUMP · RUN COMPLETE',
      title: cause,
      subtitle: 'One crash ends the run.',
      metrics: [
        { label: 'FINAL SCORE', value: Math.floor(score).toLocaleString() },
        { label: 'DISTANCE', value: distance.toFixed(2) + ' MI' },
        { label: 'PERSONAL BEST', value: record.best.toLocaleString() }
      ],
      personalBest: record.isNewBest ? 'NEW PERSONAL BEST' : 'PERSONAL BEST HELD',
      primaryText: 'RUN AGAIN',
      secondaryText: 'MAIN MENU',
      onPrimary: actions.onReplay,
      onSecondary: actions.onMainMenu,
      onHighScores: actions.onHighScores
    });
  }
}
