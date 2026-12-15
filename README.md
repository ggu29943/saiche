# 极限线联机房间服务器（部署分支）

这个分支只放部署用的文件，由 `server/taptap/` 打包生成，不要手改。

- `server.mjs`：打包好的服务器（含依赖），`npm start` 启动。
- 端口取环境变量 `LEANCLOUD_APP_PORT` 或 `PORT`。
