# R1015 CI 代码保护上传取证（2026-12-29 12:45）

- 已完成：`project.config.json::setting.uglifyFileName` false→true；`LICENSE` MIT→专有许可；全量门禁 369/369；tag `prod-ready-2026-12-29-code-protect`（`75c47d2`）。
- CI 通道 `node tools/upload_miniprogram.js prod --version=0.1.35 --desc=R1015代码保护加固与专有许可`：
  - 编译通过（`getCodeFiles: 202`, zip 1,913,090 B，不再撞 summer-compiler 20s ready 超时）；
  - 上传 URL 含 `codeprotect=1`（证实代码保护已启用）；
  - 微信返回 `20003 / -10008 invalid ip: 106.92.193.224` ⇒ **CI IP 白名单拦截，0.1.35 未上传成功**。
- 两个 R169 遗留未跟踪件已临时移出并在 finally 移回，未删除任何数据；`project.config.json` 保持 A 号 + LF。
- 待授权：在 mp 后台「开发管理 → 开发设置 → 小程序代码上传 IP 白名单」加入 `106.92.193.224` 后重跑 CI 上传，再提交审核替换 0.1.33。
