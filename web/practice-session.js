import {beginClock, chartTime, pauseClock, resumeClock} from '../core/clock.js';
import {applyStrike, newPracticeRound, advance} from '../core/practice-round.js';

// 救回练习会话。除普通按键外，还接收练习设备的失联/恢复报告。
export function takePracticeSession(chart, rate) {
  const clock = beginClock(performance.now(), 1300, rate);
  const round = newPracticeRound(chart, []);
  const events = [];
  const blackouts = []; // 完整区间（恢复后落定）
  const recovery = [];
  const open = new Map(); // lane -> 失联起点（进行中的区间，引擎里以 Infinity 占位）

  return {
    round, events, blackouts, recovery, finished: false, practice: true,
    time: () => chartTime(clock, performance.now()),
    get paused() { return clock.paused !== null; },
    togglePause() {
      if (clock.paused !== null) resumeClock(clock, performance.now());
      else {
        const wall = performance.now();
        const time = chartTime(clock, wall);
        round.held.forEach((held, lane) => { if (held) this.add('up', lane, time); });
        pauseClock(clock, wall);
      }
    },
    add(type, lane, time = this.time()) {
      if (this.finished || this.paused || time < -1000 || time > chart.end + 500 || events.length >= 4096) return;
      if (open.has(lane)) return; // 失联期间该轨无实体边沿可采信
      const event = {time: Math.max(time, round.time), lane, type};
      applyStrike(round, event);
      events.push(event);
    },
    // 设备报告某轨输入丢失。
    reportLost(lane, time = this.time()) {
      if (this.finished || this.paused || open.has(lane)) return;
      const from = Math.max(time, round.time);
      open.set(lane, from);
      round.blackouts.push({lane, from, to: Number.POSITIVE_INFINITY}); // 恢复前区间右端未知
    },
    // 设备报告某轨恢复，并告知恢复时仍按住哪些键（不算头部或补按）。
    reportRecover(lane, held = [], time = this.time()) {
      if (this.finished || !open.has(lane)) return;
      const from = open.get(lane);
      open.delete(lane);
      const to = Math.max(time, from);
      const interval = round.blackouts.find(b => b.lane === lane && b.from === from);
      if (interval) interval.to = to;
      blackouts.push({lane, from, to});
      recovery.push({lane, time: to, held: [...held]});
      // 恢复快照只更新物理按住状态，不产生任何边沿，因此不触发头部/补按。
      round.held[lane] = held.includes(lane);
    },
    blackedOut(lane) { return open.has(lane); },
    frame() {
      if (this.paused || this.finished) return;
      const now = Math.max(round.time, Math.min(this.time(), chart.end + 500));
      advance(round, now);
      this.finished = round.time >= chart.end + 500;
      if (this.finished) {
        // 赛段结束仍未恢复的失联，按赛段末尾封口，避免保存出无穷区间。
        for (const lane of [...open.keys()]) this.reportRecover(lane, [], now);
      }
    },
  };
}
