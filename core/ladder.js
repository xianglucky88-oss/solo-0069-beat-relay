// 四轨音高档：每个候选按偏好从高到低排列，第一项即旧音高。
// 数值为频率（Hz），同时保留以十二平均律半音表示的档位，便于核对半音差。
const A4 = 440;
export function hzFromSemitone(semitoneFromA4) {
  return A4 * Math.pow(2, semitoneFromA4 / 12);
}
function ladderFrom(semitones) {
  return semitones.map(semi => ({semi, hz: hzFromSemitone(semi)}));
}

// 旧音高（core/lanes.js 的 pitches）各自位于本档第一位，保证“先尽量保留旧音高”。
export const oldPitchIndex = 0;
export const pitchLadders = [
  ladderFrom([-12, -5, 0, 7, 12, 19]),    // 轨 0：旧 220Hz = A3
  ladderFrom([-5, 0, 7, 12, 17, 24]),     // 轨 1：旧 330Hz ≈ E4
  ladderFrom([0, 7, -5, 12, -2, 19]),     // 轨 2：旧 440Hz = A4
  ladderFrom([7, 12, 19, 24, 16, 28]),    // 轨 3：旧 660Hz ≈ E5
];

// 每轨固定的立体声摆位（-1 全左，+1 全右），全谱统一。
export const lanePans = [-0.8, -0.25, 0.25, 0.8];

// 默认约束参数。
export const defaultMinSemitones = 2;   // 重叠声之间至少相差的半音数
export const minOverlapMs = 20;         // 连续有声重叠达到该时长才施加约束

const NAMES = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'];
export function noteName(semi) {
  const rounded = Math.round(semi);
  const octave = 4 + Math.floor((rounded + 9) / 12);
  return `${NAMES[((rounded % 12) + 12) % 12]}${octave}`;
}
