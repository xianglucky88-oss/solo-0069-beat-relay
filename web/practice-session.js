import {beginClock, chartTime, pauseClock, resumeClock} from '../core/clock.js';
import {createPracticeRun, COUNTDOWN_MS} from '../core/practice.js';

/**
 * 选段练习会话：复用选速倍率与冻结时钟，驱动 core 的三轮状态机。
 * 暂停只冻结局内时钟并清掉按键粘连标记；active 长音保留，
 * 恢复后仍在同一轮继续。轮次切换由 run 按时间轴自动结清。
 */
export function takePracticeSession(chart, segment, rate) {
  const clock = beginClock(performance.now(), COUNTDOWN_MS, rate);
  const run = createPracticeRun(segment);
  return {
    kind: 'practice',
    chart,
    segment,
    rate,
    run,
    get round() { return run.round; },
    get events() { return run.entries.flatMap(entry => entry.events); },
    get paused() { return clock.paused !== null; },
    get finished() { return run.finished; },
    time() { return chartTime(clock, performance.now()); },
    togglePause() {
      if (clock.paused !== null) {
        resumeClock(clock, performance.now());
        return;
      }
      const wall = performance.now();
      run.advanceTo(chartTime(clock, wall));
      // 暂停期间的 keyup 不会进入状态机；清掉 held 粘连，
      // 保证恢复后松开再按能触发新音符，同时保留 active 长音的结算。
      run.round.held.fill(false);
      pauseClock(clock, wall);
    },
    add(type, lane, time = this.time()) {
      if (this.paused || this.finished) return;
      run.strike(lane, type, time);
    },
    frame() {
      if (this.paused || this.finished) return;
      run.advanceTo(this.time());
    },
  };
}
