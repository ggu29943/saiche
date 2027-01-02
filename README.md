# 极限线 APEX LINE

一款可在浏览器里直接玩的写实拟真赛车游戏，支持用键盘、手柄或触屏驾驶三辆车，在两条原创赛道上跑单人计时赛或参加最多 8 人的联机比赛，还可以用分享码交换最佳圈录像。

## 许可证 / Licensing

- 源代码以 [MIT License](LICENSE) 授权；范围与例外详见 [LICENSE-SCOPE.md](LICENSE-SCOPE.md)。
- 原创建模资源单独适用 [模型资源版权保留声明](public/assets/MODEL-LICENSE.md)（All Rights Reserved），不属于 MIT 授权。本游戏仍允许正常下载、安装与游玩。
- 既往版本已合法获得的许可不受本次调整影响。第三方素材继续遵循其原许可（见 [素材出处](docs/CREDITS.md)）。

## 运行方式

使用 Node.js 22 和 npm 10。在仓库根目录安装依赖并启动开发服务器。

```sh
npm install
npm run dev
```

打开 `http://localhost:5173`。运行 `npm run build` 生成可部署到静态站点的 `dist/` 目录。

## 联机调试

从「开始驾驶 → 多人」创建房间。房主可以在赛前设置赛道、圈数和碰撞开关。其他玩家用 5 位房间码加入，选车后点「准备」。

[房间服务开发说明](server/ghost-share/README.md) 介绍了本地启动、联机测试和各模块的分工。

## 操作说明

### 键盘

| 按键 | 操作 |
| --- | --- |
| W / ↑ | 油门 |
| S / ↓ | 刹车 / 倒车 |
| A D / ← → | 转向 |
| 空格 | 手刹 |
| Q / E | 降档 / 升档（手动挡） |
| C | 切换视角 |
| R | 重置车辆 |
| G | 幽灵车开关 |
| Esc / P | 暂停 |

### 手柄

| 按键 | 操作 |
| --- | --- |
| 左摇杆 | 转向 |
| RT | 油门 |
| LT | 刹车 / 倒车 |
| A | 手刹 |
| LB / RB | 降档 / 升档 |
| Y | 切换视角 |
| X | 重置车辆 |
| View | 幽灵车开关 |
| Menu | 暂停 |

### 触屏

| 控件 | 操作 |
| --- | --- |
| 左下「‹‹」「››」 | 按住左转 / 右转 |
| 右下「油门」 | 油门 |
| 右下「刹车」 | 刹车 / 倒车 |
| 「手刹」 | 手刹 |
| 顶部中间按钮 | 暂停 / 视角 / 重置 |
| 设置 → 触屏布局 | 转向方式、按键位置与大小 |

### 漂移辅助

在「设置 → 驾驶辅助」打开「漂移辅助」，默认关闭。单人和联机使用同一套规则，每位玩家独立选择。

1. 前进时达到 35 km/h，先打方向，再轻点手刹。第一次可以用雨燕 GTi 在宽弯试试。
2. 松开手刹，自己补油并控制路线。辅助会帮你稳住车尾。左侧仪表显示漂移角，箭头指向车尾滑动方向。从绿到黄再到红，角度越大，掉速越快。
3. 出弯时反打方向，车身回正后松开方向键或摇杆。

雨燕 GTi 补油后容易回正。金雕 R 的后轮容易甩出去，可以先轻补油，提前反打。雷隼 AWD 抓地稳，入弯先松油，再点手刹，起漂会更容易。

## 放入素材

把素材放进 `public/assets/`，在 `public/assets/manifest.json` 中填写相对该目录的文件路径。车模、贴图和音频的格式要求见 [素材规范](docs/specs/09-素材规范.md)。

- `npm run assets:check` 校验清单里的素材，列出缺失项。
- `npm run assets:optimize -- input.glb output.glb` 将输入车模压缩到指定输出文件。需要更高的顶点位置精度时，在末尾加 `--precise-positions`。

## 调试参数

| 查询参数 | 用途 |
| --- | --- |
| `?view=track&track=valley` | 打开赛道查看器。`track` 可选 `valley` 或 `coast`。 |
| `?view=drive&track=coast&car=rally` | 直接驾驶所选车辆。`car` 可选 `hatch`、`coupe` 或 `rally`。 |
| `?stats=1` | 显示 FPS、画质、draw calls、三角面数和每帧物理步数。 |
| `?q=medium` | 固定画质。可选 `low`、`medium` 或 `high`。 |
| `?online=http://127.0.0.1:8787` | 本地开发时将联机和幽灵车分享指向本机 Worker。 |
| `?p2p=0` | 关闭玩家间的 WebRTC 直连，强制经房间服务器中转位置。 |
| `?debugSun=1` | 在太阳方向显示洋红色标记。 |

## 人工验收清单

- [ ] 三辆车手感有明显区别：hatch 转向不足、宽容；coupe 后驱，深踩油门出弯会甩尾（关闭 TCS 更明显）；rally 出弯牵引力最好。
- [ ] 关闭 ABS 后急刹会抱死（刹车声和打滑声），开启 ABS 时能边刹车边转向。
- [ ] 两条赛道各开 3 圈：没有掉出地图、没有穿墙、没有看到地形穿出路面。
- [ ] 撞墙后车会被弹回，不会卡在墙里。
- [ ] 跑出一个有效圈后，下一圈出现幽灵车，差值胶囊正常显示。
- [ ] 刷新页面后最佳成绩和设置都还在。
- [ ] 手柄：摇杆转向线性、扳机油门和刹车是线性的。
- [ ] 手机横屏可以操作，竖屏会提示旋转。
- [ ] 画质切换（低/中/高）立即生效，明显看得出差别。
- [ ] 放入真实车模后，车轮位置正确、转向和滚动方向正确、换涂装生效。
- [ ] 放入 HDRI 后，阴影方向和天空里的太阳方向一致。

## 已知限制

T55 的桌面加载时间超出 4000 ms 门槛，等待用户决定。见 [加载时间记录](docs/BLOCKERS.md)。

以下素材未提供，使用程序生成的占位：

- `env/valley_sky.hdr`
- `env/coast_sunset.hdr`
- `scenery/tree_a.glb`
- `scenery/tree_b.glb`
- `scenery/tree_c.glb`
- `scenery/rock_a.glb`
- `scenery/rock_b.glb`

## 素材出处

引擎声来自 tesla-pi 使用 AngeTheGreat 的 engine-sim 离线渲染的循环录音，详见 [素材出处与许可证](docs/CREDITS.md)。

## 触屏布局

进入「设置 → 触屏布局」可在「左右按键」和「拖动条」之间切换，默认使用左右按键。点击「编辑布局」可调整按键的位置、大小和透明度；点一下圈速框或速度表，可以用「大小」滑条调整它们的大小。

## 安卓 APK

- [从 GitHub Releases 下载最新普通版 APK](https://github.com/ggu29943/saiche/releases/download/latest-debug/apex-line-debug.apk)。推送至 `main` 并构建发布成功后更新。超过 25 MiB 的安装包只从 GitHub 下载，旧下载地址会自动跳转。
- 备用方式为登录 GitHub，打开 **Actions → android** 最近一次成功运行，在 **Artifacts** 下载 `apex-line-debug-apk` 并解压。
- 本地构建普通版需要 Node.js 22、JDK 21 和 Android SDK（平台 36、Build Tools 35.0.0）。将 `ANDROID_HOME` 指向 SDK 目录，在仓库根目录执行 `npm ci` 和 `npm run android:sync`，然后在 `android/` 中运行 `./gradlew assembleStandardDebug`。产物为 `android/app/build/outputs/apk/standard/debug/app-standard-debug.apk`。
- 在安卓设置中允许下载 APK 的浏览器或文件管理器「安装未知来源应用」，再打开 APK。游戏网页与素材随 APK 安装，可以离线游玩。
- Debug 版使用调试签名。上架应用商店需要正式签名。
- 目前使用 Capacitor 默认图标。替换时将 1024×1024 的 PNG 放到 `assets/logo.png`，用官方工具 `npx @capacitor/assets generate --android` 生成各尺寸图标。
