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
| 对照修谱影响 | 用成对段落拍点分段分轨做最优有序对应，仅迁移唯一归属的原始键并导出可重开证据 | 多解归属、跨段尾误差或迁移键序矛盾必须标出 | `node tools/preview-check.js compare` |

可运行 `node tools/preview-check.js` 一次检查上表全部操作；`npm test` 会额外运行 `tools/compare-check.js` 的对照迁移场景。数据合同和显示限制见 `README.md`。
