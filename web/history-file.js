import {replay} from '../core/replay.js';
import {replayPractice} from '../core/practice-replay.js';
// 按回放版本选择判定：version 1 沿用旧判，version 2 走救回/失联规则。
function routeReplay(history) {
  const round = history.version === 1 ? replay(history) : replayPractice(history);
  if (history.version === 2) round.practice = true;
  return round;
}
export async function readHistory(file) {
  if (!file || file.size > 512000) throw Error('请选择 512 KB 以内的回放。');
  const history=JSON.parse(await file.text());
  return {history, round:routeReplay(history)};
}
export function saveHistory(history) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(history)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download='beat-relay.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
