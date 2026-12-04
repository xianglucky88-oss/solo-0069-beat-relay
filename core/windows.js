export const lateWindow = 120;
export const releaseGrace = 95;
// 双键和弦两键按下时刻之间允许的最大间隔。
export const chordPairWindow = 35;
export function grade(offset) {
  const distance = Math.abs(offset);
  return distance <= 42 ? 'perfect' : distance <= 82 ? 'good' : 'edge';
}
