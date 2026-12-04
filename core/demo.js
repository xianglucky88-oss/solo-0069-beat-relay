const patterns = [ [[0,0],[2,1],[4,2,2],[6,3]], [[0,3],[0,0],[3,1],[5,2],[7,0]], [[0,2],[1,3],[3,0,3],[5,1],[7,2]], [[0,1],[2,2],[4,0],[4,3],[6,1,2]] ];
const notes = [...patterns, ...patterns.slice(1)].flatMap((pattern, index) =>
  pattern.map(([tick, lane, hold]) => ({tick: tick + 8 * index, lane, hold, owner: 0})));
// 内置示例：第一条长音（lane2，tick4 起、长 2 拍）在中段交给操作人 1。
const firstHold = notes.find(n => n.hold > 0);
const demo = {
  tempo: [{tick: 0, bpm: 96}, {tick: 16, bpm: 126}, {tick: 32, bpm: 105}],
  capacity: [2, 2],
  notes,
  relays: [{tick: firstHold.tick + 1, lane: firstHold.lane, from: 0, to: 1}],
};
export {demo};
