import {lateWindow} from './windows.js';
export function targetAt(notes, judgments, lane, time) {
  let best;
  for (const note of notes) {
    const distance = Math.abs(note.start - time);
    if (note.chord !== undefined || note.lane !== lane || judgments[note.id] ||
        distance > lateWindow || (note.hold && time >= note.end)) continue;
    if (!best || distance < best.distance) best = {note, distance};
  }
  return best?.note;
}
