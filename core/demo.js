const patterns = [ [[0,0],[2,1],[4,2,2],[6,3]], [[0,3],[0,0],[3,1],[5,2],[7,0]], [[0,2],[1,3],[3,0,3],[5,1],[7,2]], [[0,1],[2,2],[4,0],[4,3],[6,1,2]] ];
// 第四个模式中同刻的 0/3 两轨（均为短音）标注为双键和弦，其余同拍单键保持独立计分。
const chordTags = {'4-0': 1, '4-3': 1};
export const demo = {tempo:[{tick:0,bpm:96},{tick:16,bpm:126},{tick:32,bpm:105}],
  notes: [...patterns, ...patterns.slice(1)].flatMap((pattern,index) =>
    pattern.map(([tick,lane,hold]) => ({tick: tick + 8*index, lane, hold,
      chord: index === 3 ? chordTags[`${tick}-${lane}`] : undefined})))};
