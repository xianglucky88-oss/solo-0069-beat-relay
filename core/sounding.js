// 以“所选速度下实际发声”的起止计算有声窗口；约束判定与合成渲染共用本模块，
// 保证“按实际发声起止计算”的口径完全一致。
import {attackMs, releaseMs, minNoteMs, renderMs} from './synth-constants.js';

export function noteFullEnd(note) {
  return note.hold ? note.end : note.start + minNoteMs;
}

export function soundingWindow(note, rate) {
  const start = renderMs(note.start, rate);
  const end = renderMs(noteFullEnd(note), rate);
  return {
    start,
    end,
    // 包络在起音处淡入、收音处淡出，窗口内部始终有声，端点为静音零值。
    audibleStart: start + renderMs(attackMs, rate),
    audibleEnd: end - renderMs(releaseMs, rate),
    chartStart: note.start,
    chartEnd: noteFullEnd(note),
  };
}

// 连续有声重叠时长（毫秒，渲染时间轴）。端点零值不算发声，故用严格大于判定。
export function overlapMs(a, b) {
  const lo = Math.max(a.audibleStart, b.audibleStart);
  const hi = Math.min(a.audibleEnd, b.audibleEnd);
  return hi > lo ? hi - lo : 0;
}
