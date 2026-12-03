// 验收夹具：一条越过变速点的长音（tick 12–20，变速点在 tick 16），
// 另有一条轨的音符在变速点两侧与它实际发声重叠，用于迫使某轨放弃旧音高。
// 重叠两轨的旧音高只相差 5 个半音，在 9 半音约束下必须有一轨改档。
export const acceptanceChart = {
  tempo: [
    {tick: 0, bpm: 96},
    {tick: 16, bpm: 160},
  ],
  notes: [
    {tick: 4, lane: 0},
    {tick: 12, lane: 0, hold: 8},       // 长音越过 tick 16 变速点，旧音高 A3
    {tick: 14, lane: 1, hold: 4},       // 与长音在变速点前后重叠，旧音高 E4（仅差 5 半音）
    {tick: 20, lane: 2},
    {tick: 22, lane: 3},
  ],
};

// 两轨候选档在任何组合下都凑不够半音差的硬冲突谱（验证冲突上报）。
export const conflictChart = {
  tempo: [{tick: 0, bpm: 120}],
  notes: [
    {tick: 0, lane: 0, hold: 4},
    {tick: 0, lane: 1, hold: 4},
  ],
};
