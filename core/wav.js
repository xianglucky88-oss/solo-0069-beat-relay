// 16-bit PCM 立体声 WAV 编码，浏览器与 Node 均可调用；核心编码始终返回 ArrayBuffer。
import {sampleRate} from './synth-constants.js';

export function encodeWav(mix, rate = sampleRate) {
  const frames = mix.left.length;
  const dataBytes = frames * 4; // 双声道 × 16 位
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeString = (offset, text) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeString(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeString(8, 'WAVE');
  writeString(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);            // PCM
  view.setUint16(22, 2, true);            // 双声道
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 4, true);     // 字节率
  view.setUint16(32, 4, true);            // 帧对齐
  view.setUint16(34, 16, true);
  writeString(36, 'data');
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < frames; i++) {
    for (const channel of [mix.left[i], mix.right[i]]) {
      const clamped = Math.max(-1, Math.min(1, channel));
      view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
      offset += 2;
    }
  }
  return buffer;
}

// 仅在浏览器调用：用 Blob 触发完整 WAV 下载。
export function downloadWav(mix, filename = 'four-track-preview.wav', rate = sampleRate) {
  const buffer = encodeWav(mix, rate);
  const blob = new Blob([buffer], {type: 'audio/wav'});
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
