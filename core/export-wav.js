// Node 侧合成并写出完整 WAV，与浏览器核对试听共用 core/synth-engine 的同一份 PCM。
import {writeFile} from 'node:fs/promises';
import {renderStems, sumMix} from './synth-engine.js';

// Node 的 DataView ArrayBuffer 版本：encodeWav 在无 Blob 环境返回 ArrayBuffer。
export async function buildWavBytes(chart, rate, laneHz) {
  const rendered = renderStems(chart, rate, laneHz);
  const mix = sumMix(rendered.stems);
  const {encodeWav} = await import('./wav.js');
  const buffer = encodeWav(mix, rendered.sampleRate);
  return {bytes: new Uint8Array(buffer), rendered};
}

export async function writeWav(path, chart, rate, laneHz) {
  const {bytes, rendered} = await buildWavBytes(chart, rate, laneHz);
  await writeFile(path, bytes);
  return rendered;
}
