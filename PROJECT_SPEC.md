# 错拍接力产品规格

听取分声部的短节奏，按四条键轨现场复敲。分谱速段、打击窗与长按尾结算共同决定连段，整局按输入回放。

浏览器入口为 `web/app.js`，负责绑定交互和更新结果。`core/` 按各自业务职责组织计算模块。`server/` 只提供构建后的静态文件。`tools/build.js` 将可发布文件写入 `dist/`。用户导入的数据由浏览器处理。

## 工作流

| 操作 | 结果 | 边界行为 | 单独执行的流程检查 |
| --- | --- | --- | --- |
| 载入变速谱 | 校验谱面并把各起止刻度映射到实时时点 | 拒绝同轨重叠谱面 | `node tools/preview-check.js chart` |
| 计算整局得分 | 将键事件归给候选音符并汇总判定 | 错误或缺失事件会改变连段和得分 | `node tools/preview-check.js play` |
| 完成长按 | 登记按住并根据抬起或超时完成尾判 | 过早放开只记一次漏拍 | `node tools/preview-check.js hold` |
| 冻结练习时钟 | 在暂停时冻结局内时钟并续用所选速度 | 暂停时墙钟流逝不可推进音符 | `node tools/preview-check.js pause` |
| 复算回放 | 存储输入时线后重新通过同一判定并汇总 | 时间倒序拒绝，漏打全部结算 | `node tools/preview-check.js replay` |
| 听取整段谱 | 用编译的谱面调度四种音高并保留长按时值 | 丢掉长音时值会改变试听节奏 | `node tools/preview-check.js guide` |
| 四轨节奏听写 | 按弱起拍数与拍格建立连续格位，试听全谱后在格上填答并三阶段配对判定 | 跨轨得分、短答拿长音尾分、草稿泄露答案均被拒绝 | `node tools/preview-check.js dictation` |

可运行 `node tools/preview-check.js` 一次检查上表全部操作（含 `dictation`）。数据合同和显示限制见 `README.md`。

## 四轨节奏听写模式

浏览器顶部可在「打拍接力」（原模式，逻辑与界面不变）与「四轨节奏听写」之间切换。听写制题参数为：弱起拍数 `upbeat`（1 拍 = 4 个 chart tick，弱起格与第一完整小节格位连续编号）、答案拍格 `cellTicks`（每格 tick 数，预设 1/2/4）、参与听写的轨 `tracks`（0–3 的子集）、最多试听 `maxListen`（1–3）。

- 试听由 `web/dictation-player.js` 调度：开场速度下两拍入拍计数音（最后一声对齐源谱第 0 tick），随后 `core/guide.js` 给出全部四轨声音；留白自然无声，不考声部与跨变速长音按编译时间原速、原时长出现。试听期间不渲染音符位置或答案。
- 答题在 `web/dictation-grid.js` 的同一拍格画布上进行：点按放短键（`s===e`），按下拖到结束格拉长音（`e>s`），可选中拖右端点、双击或 Delete 删除，方向键加 D/F/J/K 也可放短键；允许空拍。
- 判定在 `core/dictation.js` 的 `gradeDictation`：同轨内先在起音格差 ≤1 的图上求最大基数配对（最小费用最大流），再最小化 `Σ(|起格差|+|止格差|)`，同分按较早答案序号与较早输入顺序优先；短答对长音只给起音分、不给尾分；跨轨不配对。结果含配对明细、`missing`（漏写）与 `extras`（多写），均带轨与格位。
- 提交记录 `beat-relay-dictation-record` 带出原始 `chart`（所听谱）、`listens`（有效试听次数）、`answers`（填答）、`config.upbeat`（弱起位置）与复算结果；导入记录后进入复盘，可播放原声并用播放头/点击格位在声音与答案间定位。未提交草稿 `beat-relay-dictation-draft` 只存谱、配置、填答与试听次数，不含判定结果，恢复后仍是盲答编辑态。
