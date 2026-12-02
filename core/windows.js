export const lateWindow = 120;
export const releaseGrace = 95;
export function grade(offset) {
  const distance = Math.abs(offset);
  return distance <= 42 ? 'perfect' : distance <= 82 ? 'good' : 'edge';
}
