// 合成参数全谱统一：旧试听与新核对试听共用同一包络约定。
export const sampleRate = 44100;
export const notePeak = 0.12;        // 单音峰值（与旧 guide-player 一致）
export const attackMs = 12;          // 线性起音（谱面毫秒，随速度一起拉伸）
export const releaseMs = 12;         // 线性收音（谱面毫秒，随速度一起拉伸）
export const minNoteMs = 78;         // 非长按音的最短发声时长（同旧 guide）
export const peakCeiling = 0.9;      // 全谱统一峰值保护上限

// 谱面毫秒 → 所选速度下的渲染毫秒。
export const renderMs = (chartMs, rate) => chartMs / rate;
