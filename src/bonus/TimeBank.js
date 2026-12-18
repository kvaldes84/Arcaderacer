const SOURCES = new Set(['start', 'marker', 'pickup', 'closeCall', 'elapsed', 'penalty']);
const EMPTY_DETAIL = Object.freeze({});

export class TimeBank {
  constructor(ownerId, log = []) {
    this.ownerId = ownerId;
    this.seconds = 0;
    this.log = log;
    this.totals = { start: 0, marker: 0, pickup: 0, closeCall: 0, elapsed: 0, penalty: 0 };
  }

  change(amount, source, detail = EMPTY_DETAIL, record = true) {
    if (!SOURCES.has(source)) throw new Error('Unknown TimeBank source: ' + source);
    if (!Number.isFinite(amount)) throw new TypeError('TimeBank amount must be finite');
    const before = this.seconds;
    this.seconds = Math.max(0, before + amount);
    const applied = this.seconds - before;
    this.totals[source] += applied;
    if (record) {
      this.log.push({
        ownerId: this.ownerId,
        source,
        amount: applied,
        secondsAfter: this.seconds,
        detail
      });
    }
    return applied;
  }

  start(seconds) {
    return this.change(seconds, 'start');
  }

  addMarker(seconds, marker) {
    return this.change(seconds, 'marker', { marker });
  }

  addPickup(seconds, pickupId) {
    return this.change(seconds, 'pickup', { pickupId });
  }

  addCloseCall(seconds, trafficId) {
    return this.change(seconds, 'closeCall', { trafficId });
  }

  elapse(seconds) {
    return this.change(-Math.max(0, seconds), 'elapsed', EMPTY_DETAIL, false);
  }

  penalize(seconds, reason) {
    return this.change(-Math.max(0, seconds), 'penalty', { reason });
  }

  getTime() {
    return this.seconds;
  }
}
