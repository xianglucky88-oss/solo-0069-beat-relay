import {validateChart} from './chart-input.js';
import {compileTempo, tickTime} from './tempo.js';
import {phraseGroups} from './phrases.js';
export function compileChart(raw) {
  validateChart(raw);
  const tempo = compileTempo(raw.tempo);
  const notes = raw.notes.map(n => ({tick: n.tick, lane: n.lane, hold: n.hold ?? 0}))
    .sort((a,b) => a.tick - b.tick || a.lane - b.lane).map((n, id) => ({...n, id,
      start: tickTime(tempo, n.tick), end: tickTime(tempo, n.tick + n.hold)}));
  const occupied = [-1,-1,-1,-1];
  for (const n of notes) {
    if (n.tick <= occupied[n.lane]) throw Error('同轨音符发生重叠。');
    occupied[n.lane] = n.tick + n.hold;
  }
  return {notes, tempo, phrases: phraseGroups(notes), end: Math.max(...notes.map(n => n.end))};
}
