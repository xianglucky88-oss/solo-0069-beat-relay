// 内置四轨节奏听写示例：
// - 弱起 1 拍（tick 0–3），第一完整小节从 tick 4 开始，每小节 16 tick（4/4）；
// - 默认答案拍格为八分格（2 tick/格），弱起占 2 格，与后续小节格位连续；
// - 参与听写的是 D/F/J 三轨；K 轨是不考的伴奏声部，试听仍按原速与原长音出现；
// - 谱中含留白（若干无音符空隙），并有跨变速段的长音（lane 0 的 tick40+hold10
//   跨过 tick44 的速度段；lane 1 的 tick44+hold6 落在变速点上）。
export const dictationDemo = {
  config: {upbeat: 1, cellTicks: 2, tracks: [0, 1, 2], maxListen: 3},
  chart: {
    tempo: [
      {tick: 0, bpm: 100},
      {tick: 20, bpm: 126},
      {tick: 44, bpm: 92},
    ],
    notes: [
      // D 轨（lane 0，考）：弱起 + 四个完整小节，含跨变速长音
      {tick: 0, lane: 0},
      {tick: 4, lane: 0}, {tick: 6, lane: 0}, {tick: 8, lane: 0, hold: 4}, {tick: 14, lane: 0},
      {tick: 20, lane: 0}, {tick: 22, lane: 0}, {tick: 24, lane: 0, hold: 8}, {tick: 34, lane: 0},
      {tick: 36, lane: 0}, {tick: 38, lane: 0}, {tick: 40, lane: 0, hold: 10},
      {tick: 52, lane: 0}, {tick: 56, lane: 0}, {tick: 60, lane: 0, hold: 4}, {tick: 66, lane: 0},

      // F 轨（lane 1，考）：带留白的互补节奏
      {tick: 2, lane: 1},
      {tick: 4, lane: 1, hold: 4}, {tick: 10, lane: 1}, {tick: 12, lane: 1},
      {tick: 20, lane: 1}, {tick: 24, lane: 1, hold: 6}, {tick: 32, lane: 1},
      {tick: 36, lane: 1}, {tick: 38, lane: 1}, {tick: 44, lane: 1, hold: 6},
      {tick: 52, lane: 1, hold: 8}, {tick: 62, lane: 1}, {tick: 66, lane: 1},

      // J 轨（lane 2，考）：较密的节奏与长音
      {tick: 0, lane: 2}, {tick: 2, lane: 2},
      {tick: 4, lane: 2}, {tick: 6, lane: 2}, {tick: 8, lane: 2}, {tick: 10, lane: 2, hold: 4},
      {tick: 20, lane: 2, hold: 4}, {tick: 26, lane: 2}, {tick: 28, lane: 2}, {tick: 30, lane: 2},
      {tick: 36, lane: 2}, {tick: 40, lane: 2}, {tick: 42, lane: 2}, {tick: 46, lane: 2, hold: 4},
      {tick: 52, lane: 2}, {tick: 54, lane: 2}, {tick: 56, lane: 2}, {tick: 60, lane: 2, hold: 8},

      // K 轨（lane 3，不考）：整段伴奏长音，试听完整保留时值
      {tick: 0, lane: 3, hold: 3},
      {tick: 4, lane: 3, hold: 14},
      {tick: 20, lane: 3, hold: 14},
      {tick: 36, lane: 3, hold: 6},
      {tick: 44, lane: 3, hold: 6},
      {tick: 52, lane: 3, hold: 14},
    ],
  },
};
