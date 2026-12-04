import {compileChart} from './chart.js';
import {replay} from './replay.js';
import {solvePractice} from './practice-round.js';
import {validateBlackouts, validateRecovery, isBlackedOut} from './blackout.js';

// 救回练习回放（version 2）。version 1 沿用旧判，绝不走新规则。
export function replayPractice(data) {
  if (data?.version === 1) return replay(data);
  if (data?.version !== 2) throw Error('回放文件版本无效。');
  if (!Array.isArray(data.events) || data.events.length > 4096) throw Error('回放文件无效。');
  const chart = compileChart(data.chart);
  const blackouts = validateBlackouts(data.blackouts);
  const recovery = validateRecovery(data.recovery);

  const events = data.events.slice().sort((a, b) => a.time - b.time);
  let lastTime = -Infinity;
  for (const event of events) {
    if (!event || !Number.isFinite(event.time) || event.time < -1000 || event.time > chart.end + 500)
      throw Error('回放按键时间超出赛段。');
    if (event.time < lastTime) throw Error('回放时间需单调。');
    lastTime = event.time;
    if (!Number.isInteger(event.lane) || event.lane < 0 || event.lane > 3 ||
      (event.type !== 'down' && event.type !== 'up'))
      throw Error('回放含无效按键记录。');
    // 错误声称在失联轨中间观察到按键的记录必须拒绝。
    if (isBlackedOut(blackouts, event.lane, event.time))
      throw Error('失联区间内观察到的按键记录不可采信。');
  }

  // 恢复报告必须落在对应轨某段失联的恢复边界上，且报告的按住键不会产生任何边沿。
  for (const report of recovery) {
    const match = blackouts.find(b => b.lane === report.lane && b.to === report.time);
    if (!match) throw Error('恢复报告需对应一次失联恢复。');
  }

  const round = solvePractice(chart, events, blackouts);
  round.recovery = recovery;
  return round;
}
