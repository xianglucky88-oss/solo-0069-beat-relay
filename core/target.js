import {lateWindow} from './windows.js';
// 在某条轨上为一次按下寻找可命中的音符头。
// owner 给定时只考虑起拍归属该操作人的音符（跨拍点新起音符仍由谱面主人负责）。
export function targetAt(notes, judgments, lane, time, owner = null) {
  let best;
  for (const note of notes) {
    const distance = Math.abs(note.start - time);
    if (note.lane !== lane || judgments[note.id] || distance > lateWindow ||
      (note.hold && time >= note.end) || (owner !== null && note.owner !== owner)) continue;
    if (!best || distance < best.distance) best = {note, distance};
  }
  return best?.note;
}
