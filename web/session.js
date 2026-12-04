import {beginClock, chartTime, pauseClock, resumeClock} from '../core/clock.js';
import {applyStrike, newRound} from '../core/round.js';
import {advance} from '../core/advance.js';

export function takeSession(chart, rate) {
  const clock = beginClock(performance.now(), 1300, rate);
  const round = newRound(chart, 2);
  const events = [];
  return {
    round, events, finished: false,
    time: () => chartTime(clock, performance.now()),
    get paused() { return clock.paused !== null; },
    togglePause() {
      if (clock.paused !== null) resumeClock(clock, performance.now());
      else {
        const wall = performance.now();
        const time = chartTime(clock, wall);
        // 暂停瞬间松开两套键合中所有仍按住的键，冻结局内时钟。
        round.relay.held.forEach((bank, player) => {
          bank.forEach((slot, lane) => { if (slot && slot.up === null) this.add('up', lane, time, player); });
        });
        pauseClock(clock, wall);
      }
    },
    add(type, lane, player = 0, time = this.time()) {
      if (this.finished || this.paused || time < -1000 || time > chart.end + 500 || events.length >= 8192) return;
      const event = {time: Math.max(time, round.time), lane, type, player};
      applyStrike(round, event);
      events.push(event);
    },
    frame() {
      if (this.paused || this.finished) return;
      advance(round, Math.max(round.time, Math.min(this.time(), chart.end + 500)));
      this.finished = round.time >= chart.end + 500;
    },
  };
}
