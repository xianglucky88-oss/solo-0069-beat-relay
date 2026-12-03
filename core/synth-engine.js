// 纯 JS、确定性的离线合成：浏览器核对试听与可下载 WAV 共用同一份 PCM。
// 每个音符一个从其实际起音处累积的连续相位，跳到长音中段也接原相位；
// 包络时长与 core/sounding.js 的有声窗口同一口径，随所选速度一起拉伸；
// 全谱先汇总各立体声轨，再施加统一的峰值保护增益。
import {lanePans} from './ladder.js';
import {sampleRate, notePeak, attackMs, releaseMs, minNoteMs, peakCeiling, renderMs} from './synth-constants.js';

const samplesOf = (ms, rate) => Math.max(1, Math.round(renderMs(ms, rate) / 1000 * sampleRate));

function makeEnvelope(total, attack, release) {
  return index => {
    if (index < attack) return notePeak * (index + 1) / attack;
    if (index >= total - release) return notePeak * Math.max(0, total - index) / release;
    return notePeak;
  };
}

// renderAssignments: 每轨一个选中频率（整次试听同一套音高）。
export function renderStems(chart, rate, laneHz, options = {}) {
  const {rate: sr = sampleRate, pans = lanePans} = options;
  const attackSamples = samplesOf(attackMs, rate);
  const releaseSamples = samplesOf(releaseMs, rate);
  const totalSamples = Math.ceil(renderMs(chart.end, rate) / 1000 * sr) + releaseSamples;
  const stems = laneHz.map(() => ({left: new Float32Array(totalSamples), right: new Float32Array(totalSamples)}));
  const gainL = pans.map(pan => Math.cos((pan + 1) * Math.PI / 4));
  const gainR = pans.map(pan => Math.sin((pan + 1) * Math.PI / 4));

  for (const note of chart.notes) {
    const stem = stems[note.lane];
    const startSample = Math.round(renderMs(note.start, rate) / 1000 * sr);
    const fullEndMs = note.hold ? note.end : note.start + minNoteMs;
    const endSample = Math.round(renderMs(fullEndMs, rate) / 1000 * sr);
    const total = Math.max(2, endSample - startSample);
    const envelope = makeEnvelope(total, attackSamples, releaseSamples);
    const step = (2 * Math.PI * laneHz[note.lane]) / sr;
    let phase = 0; // 从起音零点开始，任意跳转点都能从同一相位续响
    for (let i = 0; i < total && startSample + i < totalSamples; i++) {
      const sample = Math.sin(phase) * envelope(i);
      const position = startSample + i;
      stem.left[position] += sample * gainL[note.lane];
      stem.right[position] += sample * gainR[note.lane];
      phase += step;
    }
  }

  // 全谱统一峰值保护：先求整体峰值再统一衰减，独听与全声部复听共用同一增益。
  let peak = 0;
  for (const stem of stems) {
    for (let i = 0; i < totalSamples; i++) {
      const value = Math.max(Math.abs(stem.left[i]), Math.abs(stem.right[i]));
      if (value > peak) peak = value;
    }
  }
  const protectionGain = peak > peakCeiling ? peakCeiling / peak : 1;
  if (protectionGain !== 1) {
    for (const stem of stems) {
      for (let i = 0; i < totalSamples; i++) {
        stem.left[i] *= protectionGain;
        stem.right[i] *= protectionGain;
      }
    }
  }
  return {stems, totalSamples, protectionGain, peak, sampleRate: sr,
    durationMs: (totalSamples / sr) * 1000};
}

export function sumMix(stems) {
  const totalSamples = stems[0].left.length;
  const mix = {left: new Float32Array(totalSamples), right: new Float32Array(totalSamples)};
  for (const stem of stems) {
    for (let i = 0; i < totalSamples; i++) {
      mix.left[i] += stem.left[i];
      mix.right[i] += stem.right[i];
    }
  }
  return mix;
}
