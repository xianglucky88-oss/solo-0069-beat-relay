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
| 分配练谱音高 | 按实际发声重叠建半音差约束，先保旧音高再按轨序偏好求解 | 无共同配法时报冲突轨与时段 | `node tools/preview-check.js harmony` |
| 验收变速长音 | 越过变速点的长音与另一轨重叠，迫使一轨放弃旧音高 | 锁定轨沿用旧音高，其余轨让路 | `node tools/preview-check.js acceptance` |
| 锁定音高档 | 锁定某轨沿用旧音高，整次试听同一套音高 | 锁定后无解时回到冲突上报 | `node tools/preview-check.js lock` |
| 二十毫秒阈值 | 仅对连续有声重叠 ≥20ms 的异轨音对施加约束 | 半速拉伸使重叠跨过阈值 | `node tools/preview-check.js threshold` |
| 冲突上报 | 任意候选组合都不满足半音差时报轨与渲染/谱面时段 | 冲突谱不产出 WAV | `node tools/preview-check.js conflict` |
| 合成核对试听 | 同拍速、全谱统一峰值保护、固定立体声位离线渲染 | 跳长音中段接原相位/包络/增益 | `node tools/preview-check.js synth` |
| 导出完整 WAV | 浏览器下载或 `tools/export-preview.js` 写出双声道 16 位 WAV | 全声部复听与导出逐样本相同 | `node tools/preview-check.js wav` |

可运行 `node tools/preview-check.js` 一次检查上表全部操作。数据合同和显示限制见 `README.md`。

## 练谱试听口径

- `core/ladder.js` 给出每轨按偏好排序的音高档，首项为旧音高；锁轨即把该轨候选域收缩为旧音高。
- `core/sounding.js` 以所选速度下的实际发声起止（含随速度拉伸的起音/收音包络）计算有声窗口；`core/harmony.js` 仅对连续有声重叠 ≥20ms 的异轨音对建立半音差约束。
- 求解目标依次为：放弃旧音高的轨数最少，再按轨序最小化各档偏好序号；无共同配法时返回参与冲突的轨、渲染时段与谱面时段。
- `core/synth-engine.js` 确定性离线渲染各立体声轨，先汇总再施加全谱统一峰值保护增益；浏览器 `web/preview-engine.js` 在同一渲染缓冲上换偏移实现跳听（接原相位、包络与增益），用轨增益实现临时独听，换独听轨不重置谱时、不叠播未起音。
- `core/wav.js` 编码 16 位 PCM 立体声 WAV，浏览器与 Node 共用同一份 PCM。
