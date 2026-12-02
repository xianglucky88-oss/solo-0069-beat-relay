import {pitches} from './lanes.js';
export function guideNotes(chart) {
  return chart.notes.map(n => ({onset: n.start, duration: n.hold ? n.end - n.start : 78, hz: pitches[n.lane]}));
}
