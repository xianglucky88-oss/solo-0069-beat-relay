import {validateChart} from './chart-input.js';
import {compileTempo, tickTime} from './tempo.js';
import {phraseGroups} from './phrases.js';
export function compileChart(raw) {
  validateChart(raw);
  const tempo = compileTempo(raw.tempo);
  // id 按谱面给定顺序分配：减负取舍的并列规则依赖该原始顺序，不做重排。
  const notes = raw.notes.map((n, id) => {
    const hold = n.hold ?? 0;
    return {tick: n.tick, lane: n.lane, hold, id,
      start: tickTime(tempo, n.tick), end: tickTime(tempo, n.tick + hold)};
  });
  const occupied = [-1,-1,-1,-1];
  for (const n of notes) {
    if (n.tick <= occupied[n.lane]) throw Error('同轨音符发生重叠。');
    occupied[n.lane] = n.tick + n.hold;
  }
  return {notes, tempo, phrases: phraseGroups(notes), end: Math.max(...notes.map(n => n.end))};
}
