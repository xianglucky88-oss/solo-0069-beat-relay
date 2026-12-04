import {validateChart} from './chart-input.js';
import {compileTempo, tickTime} from './tempo.js';
import {phraseGroups} from './phrases.js';
import {lateWindow} from './windows.js';

// 把带和弦编号的短音整理成双键和弦组，并校验谱面对和弦的全部限制。
function buildChords(notes) {
  const members = new Map();
  for (const note of notes) {
    if (note.chord === undefined) continue;
    if (note.hold) throw Error('和弦只能由短音组成。');
    if (!members.has(note.chord)) members.set(note.chord, []);
    members.get(note.chord).push(note);
  }
  const chords = [...members].map(([tag, ids]) => {
    const group = [...ids].sort((a, b) => a.id - b.id);
    if (group.length !== 2) throw Error('每个和弦编号必须恰好对应两键。');
    const [first, second] = group;
    if (first.tick !== second.tick) throw Error('和弦两键必须同拍。');
    if (first.lane === second.lane) throw Error('和弦两键必须落在不同轨道。');
    return {tag, ids: group.map(n => n.id), tick: first.tick, lanes: group.map(n => n.lane),
      start: first.start, windowEnd: first.start + lateWindow, order: first.id};
  }).sort((a, b) => a.start - b.start || a.order - b.order);

  // 普通音符只允许出现在同轨和弦判定窗以外；同拍未标注的单键保持独立计分。
  const chordNoteIds = new Set(chords.flatMap(group => group.ids));
  for (const note of notes) {
    if (chordNoteIds.has(note.id)) continue;
    for (const group of chords) {
      if (group.lanes.includes(note.lane) && Math.abs(note.start - group.start) <= lateWindow)
        throw Error('普通音符不能与同轨和弦的判定窗重叠。');
    }
  }

  // 判定窗在共用物理按键时才算竞争；每组最多与另一组重叠。
  for (let i = 0; i < chords.length; i++) {
    let overlaps = 0;
    for (let j = 0; j < chords.length; j++) {
      if (i === j) continue;
      const a = chords[i], b = chords[j];
      const sharedLane = a.lanes.some(lane => b.lanes.includes(lane));
      // 窗区间为 [start-120, start+120]，起点相差不超过 240ms 即相交。
      if (sharedLane && Math.abs(a.start - b.start) <= lateWindow * 2) overlaps++;
    }
    if (overlaps > 1) throw Error('每组和弦最多只能与另一组和弦的判定窗重叠。');
  }
  // 任意时点上交叠的竞争组件最多只能容纳两组，保证候选收齐后可成对裁决。
  for (let i = 0; i < chords.length; i++) {
    for (let j = i + 1; j < chords.length; j++) {
      if (Math.abs(chords[i].start - chords[j].start) > lateWindow * 2) continue;
      for (let k = j + 1; k < chords.length; k++) {
        if (Math.abs(chords[i].start - chords[k].start) <= lateWindow * 2 &&
            Math.abs(chords[j].start - chords[k].start) <= lateWindow * 2)
          throw Error('同一时刻最多只能有两组和弦的判定窗重叠。');
      }
    }
  }
  return chords;
}

export function compileChart(raw) {
  validateChart(raw);
  const tempo = compileTempo(raw.tempo);
  const notes = raw.notes.map(n => ({tick: n.tick, lane: n.lane, hold: n.hold ?? 0, chord: n.chord}))
    .sort((a,b) => a.tick - b.tick || a.lane - b.lane).map((n, id) => ({...n, id,
      start: tickTime(tempo, n.tick), end: tickTime(tempo, n.tick + n.hold)}));
  const occupied = [-1,-1,-1,-1];
  for (const n of notes) {
    if (n.tick <= occupied[n.lane]) throw Error('同轨音符发生重叠。');
    occupied[n.lane] = n.tick + n.hold;
  }
  const chords = buildChords(notes);
  return {notes, tempo, phrases: phraseGroups(notes), chords, end: Math.max(...notes.map(n => n.end))};
}
