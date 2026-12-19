# 联机房间与幽灵车分享

## 本地验证

在仓库根目录安装游戏依赖后，另开一个终端启动本地 Worker。

```sh
cd server/ghost-share
npm ci
npx wrangler dev --local --port 8787
```

保持 Worker 运行，在仓库根目录执行检查。浏览器测试需要 Playwright 的 Chromium。若 8787 端口没有服务，联机用例会跳过，应确认报告中列出了实际通过的用例。

```sh
npx tsc --noEmit -p server/ghost-share
node server/ghost-share/test/rooms.mjs
node server/ghost-share/test/smoke.mjs
npx playwright test --trace off tests/e2e/online.spec.ts
```

手动联调时运行 `npm run dev`，用两个独立浏览器会话打开 `http://localhost:5173/?online=http://127.0.0.1:8787`。在地址末尾加 `&p2p=0` 可以单独验证中转。测试房间和分享文件都保存在本地。

排查联机测试超时时，先看房间处在哪个阶段。

- 一直等不到倒计时，先检查两端是否都在 30 秒内完成首帧预热并发送 `loaded`。若无人按时就绪，房间会直接结算。延长浏览器等待时间无法改变服务端的发车规则。
- 两端始终走中转，可以在调试页用 `window.__apex.state().onlinePaths` 查看路径。直连要求浏览器能建立 WebRTC 数据通道，且往返延迟连续优于中转。受管浏览器限制 UDP 时，先检查 ICE 是否收集到了可用地址。

## 从哪里改

| 需求 | 代码入口 |
| --- | --- |
| 房间消息、字段校验、比赛时钟和名次规则 | [protocol.ts](../../src/net/protocol.ts) |
| 入房、房主权限、加载、暂停、掉线和结算 | [roomState.ts](src/roomState.ts) |
| WebSocket 连接、休眠恢复、持久化、闹钟和广播 | [room.ts](src/room.ts) |
| 重连、对时和玩家之间的直连选择 | [onlineClient.ts](../../src/net/onlineClient.ts) 和 [peerMesh.ts](../../src/net/peerMesh.ts) |
| 房间设置、入房取消、快照和每位玩家的位置缓冲 | [onlineSession.ts](../../src/game/onlineSession.ts) |
| 远端车的碰撞位置和画面位置 | [remotePose.ts](../../src/game/remotePose.ts) 和 [onlineRace.ts](../../src/game/onlineRace.ts) |
| 分享文件头、帧压缩和存取 | [ghostFormat.ts](../../src/net/ghostFormat.ts)、[ghostShare.ts](../../src/game/ghostShare.ts) 和 [index.ts](src/index.ts) |

## 容易混淆的时序

- 服务端把房间快照和各项截止时间一起存储。闹钟只设最近一次到期时间，唤醒时处理所有到期事件。测试可以直接向 `RoomState` 传入服务器毫秒数来模拟超时和休眠恢复。
- 客户端按比赛时间合并直连与中转的位姿，丢弃重复和乱序包。房主暂停时比赛时钟冻结，恢复后冲线窗口也要顺延。个人暂停只影响本车。
- 画面用延后插值，碰撞用最近一包外推。两者在接近对手时对齐。详细时限见 [规格 07 §7.6c](../../docs/specs/07-游戏流程与UI.md)。
