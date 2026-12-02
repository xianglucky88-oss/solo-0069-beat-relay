import {compileChart} from '../core/chart.js';
export async function readChart(file){
  if (!file || file.size>128000) throw Error('请选择 128 KB 以内的谱面。');
  const raw=JSON.parse(await file.text());
  return {raw, chart:compileChart(raw)};
}
