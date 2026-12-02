import {guideNotes} from '../core/guide.js';
let context;
let playing = [];
let playback = 0;
export function stopGuide() {
  ++playback;
  for (const node of playing) node.stop();
  playing = [];
}
export async function playGuide(chart, rate) {
  stopGuide();
  const id=playback;
  context ??= new AudioContext();
  await context.resume();
  if(id!==playback)return;
  const origin = context.currentTime + 0.06;
  for (const note of guideNotes(chart)) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = origin + note.onset / (1000*rate);
    const end = start + Math.max(0.045,note.duration/(1000*rate));
    oscillator.frequency.value = note.hz;
    gain.gain.setValueAtTime(0,start);
    gain.gain.linearRampToValueAtTime(0.12,start+0.012);
    gain.gain.linearRampToValueAtTime(0,end);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end);
    oscillator.onended = () => { playing = playing.filter(node => node !== oscillator); };
    playing.push(oscillator);
  }
}
