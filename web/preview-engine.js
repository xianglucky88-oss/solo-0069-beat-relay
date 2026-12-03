// 浏览器核对试听：一次性渲染好各轨 PCM，跳转只是把同一段缓冲换个偏移播放，
// 因此跳到仍在响的长音中间会接着原相位、原包络和全谱保护增益响；
// 独听通过轨增益实时静音实现，换独听轨从当前谱时换声，不重新调度、不叠播。
import {renderStems, sumMix} from '../core/synth-engine.js';
import {sampleRate} from '../core/synth-constants.js';

export function createPreview(chart, laneHz, rate) {
  const rendered = renderStems(chart, rate, laneHz);
  const {stems, totalSamples, protectionGain, durationMs} = rendered;
  const mix = sumMix(stems);

  let context, buffers, laneGain, mixNode;
  let activeNodes = [];
  let position = 0;          // 当前谱时（渲染时间毫秒）
  let startedAt = 0;         // 正在播放时对应的 context 时间
  let playing = false;
  let soloLane = null;       // null = 全声部复听
  const listeners = new Set();
  const emit = () => listeners.forEach(fn => fn());

  function ensureGraph() {
    if (context) return;
    context = new AudioContext({sampleRate});
    mixNode = context.createGain();
    mixNode.gain.value = 1;
    mixNode.connect(context.destination);
    buffers = stems.map(stem => {
      const buffer = context.createBuffer(2, totalSamples, sampleRate);
      buffer.copyToChannel(stem.left, 0);
      buffer.copyToChannel(stem.right, 1);
      return buffer;
    });
    laneGain = stems.map(() => {
      const gain = context.createGain();
      gain.gain.value = 1;
      gain.connect(mixNode);
      return gain;
    });
  }

  function stopSource() {
    for (const node of activeNodes) {
      try { node.onended = null; node.stop(); } catch { /* 已停止 */ }
      node.disconnect();
    }
    activeNodes = [];
  }

  function startFrom(offsetMs) {
    ensureGraph();
    stopSource();
    const offset = Math.min(Math.max(0, offsetMs / 1000), durationMs / 1000);
    let finishedTracks = 0;
    buffers.forEach((buffer, lane) => {
      const node = context.createBufferSource();
      node.buffer = buffer;
      node.connect(laneGain[lane]);
      node.onended = () => {
        node.disconnect();
        // 全部轨播到缓冲末端才结算为结束，避免某轨提前收尾误判。
        if (++finishedTracks === buffers.length && activeNodes.length) {
          playing = false;
          position = durationMs;
          activeNodes = [];
          emit();
        }
      };
      node.start(0, offset);
      activeNodes.push(node);
    });
    startedAt = context.currentTime;
    position = offsetMs;
    playing = true;
    emit();
  }

  return {
    rate, durationMs, protectionGain, totalSamples, mix, stems, sampleRate,
    get playing() { return playing; },
    get time() {
      if (!playing) return position;
      return Math.min(durationMs, position + (context.currentTime - startedAt) * 1000);
    },
    get soloLane() { return soloLane; },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    async play() {
      ensureGraph();
      await context.resume();
      if (position >= durationMs) position = 0;
      startFrom(position);
    },
    pause() {
      if (!playing) return;
      position = this.time;
      playing = false;
      stopSource();
      emit();
    },
    // 跳到任意谱时：停止旧调度再从该偏移起播，长音中段按原相位/包络续响。
    seek(timeMs) {
      const wasPlaying = playing;
      position = Math.min(Math.max(0, timeMs), durationMs);
      if (wasPlaying) startFrom(position);
      else { stopSource(); emit(); }
    },
    // 临时独听一轨；未选轨在其原本起音处保持安静。取消独听不重置谱时。
    setSolo(lane) {
      soloLane = lane;
      ensureGraph();
      laneGain.forEach((gain, index) => {
        gain.gain.setTargetAtTime(lane === null || lane === index ? 1 : 0, context.currentTime, 0.004);
      });
      emit();
    },
    dispose() {
      stopSource();
      listeners.clear();
    },
  };
}
