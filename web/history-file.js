import {replay} from '../core/replay.js';
import {reviewPractice} from '../core/practice.js';
export async function readHistory(file) {
  if (!file || file.size > 512000) throw Error('请选择 512 KB 以内的回放。');
  const history = JSON.parse(await file.text());
  if (history?.kind === 'practice' || history?.version === 2) {
    return {practice: reviewPractice(history)};
  }
  return {history, round: replay(history)};
}
export function saveHistory(history) {
  const url=URL.createObjectURL(new Blob([JSON.stringify(history)],{type:'application/json'}));
  const a=document.createElement('a'); a.href=url; a.download='beat-relay.json'; a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
