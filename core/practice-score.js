import {practicePoints} from './rescue.js';

// 救回练习计分。unverifiable（无法核验）从准确率分母中排除，不计漏拍、不计分。
export function practiceScore(round) {
  const counts = {perfect: 0, good: 0, edge: 0, miss: 0, unverifiable: 0};
  let total = 0;
  let verifiable = 0;
  for (const j of round.judgments) {
    if (!j || j.result === 'holding') continue;
    counts[j.result]++;
    if (j.result === 'unverifiable') continue;
    verifiable++;
    total += practicePoints[j.result] ?? 0;
  }
  return {
    ...counts,
    total,
    // 分母只含可核验的音；全部无法核验时准确率记为 0，避免除零。
    accuracy: verifiable ? total / (verifiable * 100) : 0,
    best: round.best,
    strays: round.strays,
  };
}
