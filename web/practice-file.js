import {reviewPractice} from '../core/practice.js';

const MAX_BYTES = 512000;

/** 读取并复算一份练习记录；轮次级异常会保留在 review 中。 */
export async function readPracticeFile(file) {
  if (!file || file.size > MAX_BYTES) throw Error('请选择 512 KB 以内的练习记录。');
  const data = JSON.parse(await file.text());
  return reviewPractice(data);
}

/** 下载任意 JSON 记录。 */
export function downloadJson(record, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(record)], {type: 'application/json'}));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
