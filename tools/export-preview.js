// 用法：
//   node tools/export-preview.js <谱面.json> [速度倍率=1] [输出.wav] [锁定轨,逗号分隔] [最小半音差]
// 无共同配法时打印冲突轨与时段并以非零码退出。
import {readFile} from 'node:fs/promises';
import {compileChart} from '../core/chart.js';
import {solveHarmony} from '../core/harmony.js';
import {writeWav} from '../core/export-wav.js';
import {noteName} from '../core/ladder.js';

const [chartPath, rateArg = '1', outArg, lockArg = '', semiArg] = process.argv.slice(2);
if (!chartPath) {
  console.error('请提供谱面 JSON 路径。');
  process.exit(2);
}
const rate = Number(rateArg);
if (![1, 0.75, 0.5].includes(rate)) throw Error('速度倍率需为 1、0.75 或 0.5。');
const output = outArg ?? 'preview.wav';
const lockedLanes = lockArg ? lockArg.split(',').map(value => Number(value)) : [];
const minSemitones = semiArg === undefined ? undefined : Number(semiArg);

const raw = JSON.parse(await readFile(chartPath, 'utf8'));
const chart = compileChart(raw);
const result = solveHarmony(chart, rate, {lockedLanes, ...(minSemitones === undefined ? {} : {minSemitones})});
if (!result.ok) {
  console.error('无共同配法，冲突如下：');
  for (const conflict of result.conflicts) {
    console.error(`轨 ${conflict.lanes.join('、')} 在渲染 ${conflict.start.toFixed(0)}–${conflict.end.toFixed(0)}ms ` +
      `（谱面 ${conflict.chartStart.toFixed(0)}–${conflict.chartEnd.toFixed(0)}ms）无法满足 ${conflict.minSemitones} 半音差。`);
  }
  process.exit(1);
}
const laneHz = result.assignments.map(a => a.hz);
const rendered = await writeWav(output, chart, rate, laneHz);
console.log(`已写出 ${output}`);
for (const assignment of result.assignments) {
  const tag = assignment.keptOld ? '保留旧音高' : `改用偏好第 ${assignment.pick + 1} 档`;
  const lock = assignment.locked ? '（锁定）' : '';
  console.log(`轨 ${assignment.lane}: ${noteName(assignment.semi)} ${assignment.hz.toFixed(1)}Hz ${tag}${lock}`);
}
console.log(`峰值保护增益 ${rendered.protectionGain.toFixed(4)}，时长 ${(rendered.durationMs / 1000).toFixed(2)}s`);
