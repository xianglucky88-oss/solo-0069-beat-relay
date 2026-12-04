// 救回练习的固定规则。旧模式（core/windows.js）的窗口与判定保持不变。
export const rescueWindow = {
  maxRetries: 2, // 同一长音最多补按两次
  maxGap: 80, // 每次断开不得超过 80 毫秒
  maxTotalGap: 100, // 所有短断口合计不得超过 100 毫秒
};

// 头部命中档位（与 core/windows.js 的 grade 保持同一组窗口）。
export function headGrade(offset) {
  const distance = Math.abs(offset);
  if (distance <= 42) return 'perfect';
  if (distance <= 82) return 'good';
  return 'edge';
}

const lower = {perfect: 'good', good: 'edge', edge: 'edge'};

// 合格救回在头部判定上降一级；最低命中档（edge）保持不变。
export function rescueGrade(headResult) {
  return lower[headResult] ?? 'edge';
}

// 同一组机会结束后择优：先比保住音符数，再比总分，再比保较早谱音，再比用较早按键。
// 这里只负责单个判定档位的分值，整组比较在 practice-round.js 里完成。
export const practicePoints = {perfect: 100, good: 70, edge: 30, miss: 0, unverifiable: 0};

export function isHit(result) {
  return result === 'perfect' || result === 'good' || result === 'edge';
}
