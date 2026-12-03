// 听写试听播放器：
// - 试听只给“入拍提示”（开场速度下的两拍计数音，最后一拍对齐源谱 tick 0）
//   与各轨声音（复用 guideNotes，全部四轨、留白自然无声、长音保留原时长，
//   速度段按编译结果调度，即原速）；
// - 复盘时支持从指定 tick 定位播放，并通过 onTick 回传局内毫秒驱动播放头。
// 与原打拍模式的 playGuide/stopGuide 相互独立，互不影响。

import {guideNotes} from '../core/guide.js';
import {tickTime} from '../core/tempo.js';
import {TICKS_PER_BEAT} from '../core/dictation.js';

export class DictationPlayer {
  constructor() {
    this.ctx = null;
    this.generation = 0;
    this.nodes = new Set();
    this.raf = 0;
    this.running = false;
  }

  stop() {
    this.generation++;
    this.running = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    for (const node of this.nodes) {
      try { node.stop(); } catch { /* 已停止 */ }
    }
    this.nodes.clear();
  }

  _tone(hz, start, end, peak = 0.12, type = 'triangle') {
    const ctx = this.ctx;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = type;
    oscillator.frequency.value = hz;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(peak, start + 0.012);
    gain.gain.linearRampToValueAtTime(0, end);
    oscillator.connect(gain).connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(end);
    oscillator.onended = () => { this.nodes.delete(oscillator); };
    this.nodes.add(oscillator);
  }

  _click(at, hz, peak) {
    this._tone(hz, at, at + 0.06, peak, 'sine');
  }

  // opts: {fromTick=0, countIn=true, onTick(ms), onEnd()}
  async play(chart, opts = {}) {
    const {fromTick = 0, countIn = true, onTick = null, onEnd = null} = opts;
    this.stop();
    const generation = this.generation;
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) throw Error('当前浏览器不支持 Web Audio。');
    this.ctx ??= new AudioCtor();
    await this.ctx.resume();
    if (generation !== this.generation) return;
    const ctx = this.ctx;

    const notes = guideNotes(chart);
    const firstBpm = chart.tempo[0].bpm;
    const beatMs = 60000 / firstBpm; // 1 拍 = 四分音符 = TICKS_PER_BEAT 个 tick
    const fromMs = tickTime(chart.tempo, fromTick);
    const withCountIn = countIn && fromTick === 0;
    const countInBeats = withCountIn ? 2 : 0;
    const countInMs = countInBeats * beatMs;

    // anchor 是 AudioContext 时间轴上对应源谱 fromMs 的时刻；
    // 完整试听时把计数音排在 anchor 之前，最后一声正好落在源 tick 0。
    const anchor = ctx.currentTime + 0.12 + countInMs / 1000;

    for (let i = 0; i < countInBeats; i++) {
      const at = anchor - countInMs / 1000 + (i * beatMs) / 1000;
      this._click(at, i === countInBeats - 1 ? 1760 : 1180, i === countInBeats - 1 ? 0.22 : 0.15);
    }

    for (const note of notes) {
      if (note.onset < fromMs - 1) continue;
      const start = anchor + (note.onset - fromMs) / 1000;
      const end = start + Math.max(0.045, note.duration / 1000);
      this._tone(note.hz, start, end);
    }

    this.running = true;
    const tick = () => {
      if (generation !== this.generation) return;
      const sourceMs = fromMs + (ctx.currentTime - anchor) * 1000;
      try { onTick?.(sourceMs); } catch { /* 回调异常不影响播放 */ }
      if (sourceMs >= chart.end + 250) {
        this.running = false;
        try { onEnd?.(); } catch { /* 忽略 */ }
        return;
      }
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }
}

export {TICKS_PER_BEAT};
