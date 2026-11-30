# APEX LINE 车辆模型

游戏从 [素材清单](../public/assets/manifest.json) 读取三个 GLB。下列车模图均由交付的 GLB 渲染，使用驾驶场景的材质替换和车型默认涂装。

| 车型 | 正上方 | 前 3/4 | 正侧面 | 正后方 |
| --- | --- | --- | --- | --- |
| 雨燕 GTi · hatch | [![雨燕 GTi 正上方](screenshots/car-hatch-top.png)](screenshots/car-hatch-top.png) | [![雨燕 GTi 前 3/4](screenshots/car-hatch-front.png)](screenshots/car-hatch-front.png) | [![雨燕 GTi 正侧面](screenshots/car-hatch-side.png)](screenshots/car-hatch-side.png) | [![雨燕 GTi 正后方](screenshots/car-hatch-back.png)](screenshots/car-hatch-back.png) |
| 金雕 R · coupe | [![金雕 R 正上方](screenshots/car-coupe-top.png)](screenshots/car-coupe-top.png) | [![金雕 R 前 3/4](screenshots/car-coupe-front.png)](screenshots/car-coupe-front.png) | [![金雕 R 正侧面](screenshots/car-coupe-side.png)](screenshots/car-coupe-side.png) | [![金雕 R 正后方](screenshots/car-coupe-back.png)](screenshots/car-coupe-back.png) |
| 雷隼 AWD · rally | [![雷隼 AWD 正上方](screenshots/car-rally-top.png)](screenshots/car-rally-top.png) | [![雷隼 AWD 前 3/4](screenshots/car-rally-front.png)](screenshots/car-rally-front.png) | [![雷隼 AWD 正侧面](screenshots/car-rally-side.png)](screenshots/car-rally-side.png) | [![雷隼 AWD 正后方](screenshots/car-rally-back.png)](screenshots/car-rally-back.png) |

## 车头与雨燕车顶

车头正面的大弧与两端的小圆角相切，侧面用一段圆弧衔接引擎盖和保险杠。下表在压缩后的 GLB 上测量。圆角半径取整车俯视轮廓，中线前凸量取大灯发光区中间高度，在左右圆角最前端与车头正面的切点处比较。

| 车型 | 俯视圆角半径 | 灯高中线前凸 | 灯高保险杠宽 |
| --- | ---: | ---: | ---: |
| 雨燕 GTi | 0.252 m | 8.8 cm | 1.744 m |
| 金雕 R | 0.299 m | 8.7 cm | 1.806 m |
| 雷隼 AWD | 0.249 m | 8.9 cm | 1.743 m |

与改前相比，三车的放样最大宽度、车长和四轮中心坐标均一致。两版 GLB 解码后的最大车宽差为 0.09 mm，来自网格压缩。

在雨燕 B 柱附近（车模 Z = −0.62 m），沿同一横截面从中线向外量 10、20、40 cm，旧版依次下降 2.3、8.6、33.5 mm，新版依次下降 1.2、5.1、24.6 mm。车顶曲面沿原有边界接入立柱、风挡与贴顶尾翼，最高点仍为 1.44 m。

## 横向尺寸

以下数值来自解码后的 Meshopt GLB，单位为米。车身宽度包含轮拱翻边、不计后视镜。前后保险杠取对应灯具发光区域各高度处两侧外皮的最小横向跨度。窗下沿取两轴中点横截面，车顶取金属顶板最宽处。

| 车型 | 车身最宽处，改前 → 改后 | 前保险杠，改前 → 改后 | 后保险杠，改前 → 改后 | 窗下沿，改前 → 改后 | 车顶宽度 |
| --- | --- | --- | --- | --- | ---: |
| 雨燕 GTi | 1.839 → 1.800 | 1.396 → 1.744 | 1.617 → 1.767 | 1.573 → 1.668 | 1.240 |
| 金雕 R | 1.983 → 1.870 | 1.334 → 1.806 | 1.821 → 1.841 | 1.389 → 1.646 | 1.220 |
| 雷隼 AWD | 1.838 → 1.840 | 1.411 → 1.743 | 1.637 → 1.767 | 1.592 → 1.709 | 1.260 |

轮拱外缘沿整段胎宽放样，两端的圆角单独控制保险杠回包的深度。雷隼的车门和中段宽 1.800 m，仅前后轮拱每侧外扩 20 mm。四条轮胎均宽 255 mm，轮距为 1.560 m。按每像素 1 mm 从正上方检查，三个模型的十二条轮胎均被轮拱遮住，满足雷隼允许外露 3 mm 的验收标准。

## 离地高度对照

[![三车在同一地面上的正侧视图，水平线间距 0.1 米](screenshots/cars-side-heights.png)](screenshots/cars-side-heights.png)

三车共用正交相机、比例尺和地面零线，每条水平线相隔 0.1 m。下表高度取自交付的 GLB，单位为米。腰线取侧窗玻璃下沿，引擎盖取前轴正上方的车身中线，保险杠后倾角从竖直方向量起。

| 测量项 | 雨燕 GTi | 雷隼 AWD | 金雕 R |
| --- | ---: | ---: | ---: |
| 车顶最高点 | 1.44 | 1.47 | 1.30 |
| 腰线 | 0.98 | 1.00 | 0.88 |
| 前轴上方引擎盖 | 0.90 | 0.86 | 0.72 |
| 引擎盖相机离地高度 | 1.121 | 1.134 | 1.032 |
| 引擎盖相机 Z 坐标 | 1.425 | 1.238 | 1.150 |
| 车头最前端上沿 | 0.75 | 0.70 | 0.58 |
| 前保险杠下部正面中心后倾角 | 7° | 8° | 18° |
| 车顶至腰线的高度 ÷ 腰线高度 | 46.9% | 47.0% | 47.7% |

此前车宽与车尾验收的机位保存在下表。

| 车型 | 归档图片 |
| --- | --- |
| 雨燕 GTi | [此前的正前方](screenshots/car-hatch-head-on.png) · [后 3/4](screenshots/car-hatch-rear.png) |
| 金雕 R | [此前的正前方](screenshots/car-coupe-head-on.png) · [后 3/4](screenshots/car-coupe-rear.png) |
| 雷隼 AWD | [此前的正前方](screenshots/car-rally-head-on.png) · [后 3/4](screenshots/car-rally-rear.png) |

## 建模方法

车头朝 +Z，左侧为 +X，竖直向上为 +Y，脚本以米为单位。地面原点取前后车轴中点的投影。车轮中心直接取自各车的轮距、轴距和轮胎半径，四个车轮节点分别绕局部 X 轴滚动。

车壳沿车长方向放样。每种车型都有独立的前后悬、挡风玻璃起点和车顶轮廓。引擎盖从风挡底部经前轴到车头用保形三次插值连续下降。横向曲面从中线经过轮拱肩部弯到车侧。轮胎上方留出实际开口，开口内侧接深色轮罩，外侧沿弧线翻边。前保险杠的上沿用水平接缝标出，正面的横截面向两侧包回翼子板。

后窗下沿、后翼子板、行李厢盖与后保险杠沿同一组截面放样。相邻曲面共享边界采样点和法线。保险杠为灯具留出真实开口，密封边略低于外皮，灯罩和发光区沿外皮曲率填入开口。压缩后的三车灯面相对同一横向位置与高度的车身曲面最多凸出 2.8 mm。

后保险杠下缘按每根排气管的位置切出圆孔。孔边向内翻成凹槽，镀铬管口固定在槽底，内壁一直延伸到深色管底。雨燕为单侧双出，金雕为左右双出，雷隼为单出。压缩后沿五个管口的圆周测量，管唇比同一位置的保险杠表面向后伸出 24.2–25.1 mm。

- 雨燕 GTi 从 B 柱向后的车顶下收 9.0 cm。后窗中心线上沿比下沿靠前 25.4 cm，与竖直方向成 30.0°。C 柱两侧玻璃边缘之间约 9–11 cm。无支架尾翼接着车顶后缘向后伸出 18 cm，两侧尾灯开口各宽 35 cm、高 8 cm。前大灯外框下沿约 0.56 m，高于 0.52 m 的保险杠上沿。
- 雷隼 AWD 的后窗带独立玻璃和加热丝，行李厢盖支撑大尾翼。尾灯两侧各宽 30 cm、高 10 cm，后翼子板平顺接入厢盖。前轴中线处引擎盖离地 0.860 m，前轴前方设进气口。大灯外框下沿约 0.51 m，前保险杠上沿为 0.48 m。
- 金雕 R 的驾驶舱与车顶后缘相对改前向前移 15 cm。后窗中心线的水平投影长 65.4 cm，后窗下沿到车尾的厢盖长 45.3 cm，末端鸭尾上扬 1.9 cm。前后保险杠底部均高 0.150 m。贯穿尾灯宽 1.70 m，前翼子板保留连续漆面。

三车的胎面、内外胎壁和防擦凸缘共用 `#151515` 的非金属橡胶材质，轮辋单独着色。导出器按材质合并同一刚体上的零件，减面时锁住曲面接缝和车顶、引擎盖、保险杠及前唇的中线测量点。每侧的前后轮共用网格数据，并由各自的节点驱动。

| 交付文件 | 车长 | 轴距 | 轮距 | 轮胎半径 | 整车三角面 | 压缩后大小 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [hatch.glb](../public/assets/cars/hatch/hatch.glb) | 4.263 m | 2.60 m | 1.54 m | 0.315 m | 72,698 | 348,352 B |
| [rally.glb](../public/assets/cars/rally/rally.glb) | 4.659 m | 2.62 m | 1.56 m | 0.325 m | 73,245 | 356,068 B |
| [coupe.glb](../public/assets/cars/coupe/coupe.glb) | 4.444 m | 2.65 m | 1.58 m | 0.335 m | 72,768 | 343,608 B |

车身零件归在 `body` 下。前风挡、后窗和左右两侧的四块侧窗各自使用独立网格，材质均为 `glass`。游戏通过 `paint` 统一更换车漆，按 `light_head`、`light_tail` 和 `light_brake` 分别设置前灯、尾灯和刹车灯。截图脚本使用车轮着地的静置姿态和同一套摄影棚灯光，正前方和正后方均为沿车身纵轴的正交投影。

## 生成与验收

在仓库根目录执行以下命令。生成器和截图脚本均支持在命令末尾加车型 ID，单独处理一辆车。首次截图前可用 `npx playwright install chromium` 安装浏览器。

```sh
node scripts/models/generate.mjs
npm run assets:check
node scripts/models/capture.mjs --views=top,front,side,back
```

生成器先在临时目录写出原始网格，再调用 `scripts/optimize-assets.mjs` 压缩。成功后将打包的 GLB 移入素材目录。车模的 Meshopt 压缩使用 16 位位置量化，保留各车轮的独立节点、朝向、材质和车身尺寸。引擎盖相机在加载时从风挡最前端向前量 0.20 m，并在此处的实际车漆表面上方取 0.25 m。

在本地运行 `npm run dev` 后，打开 `/?view=drive&track=valley&car=hatch&paint=0`。把 `car` 改为 `coupe` 或 `rally` 可切换车型。涂装编号为 0–3，驾驶时可在浏览器控制台执行 `window.__apex.setPaint(2)` 原地换色。`window.__apex.state().carModel` 显示当前加载的模型来源，正常为 `glb`，文件缺失或无法解析时为 `placeholder`。

## 游戏内高画质截图

| 赛道与视角 | 画面 |
| --- | --- |
| 云杉谷 · 雷隼 AWD 追尾 | [查看截图](screenshots/fix-valley-rally-chase.png) |
| 灯塔海岸 · 金雕 R 迎着太阳 | [查看截图](screenshots/fix-coast-coupe-chase-toward-sun.png) |
| 灯塔海岸 · 金雕 R 背对太阳 | [查看截图](screenshots/fix-coast-coupe-chase-away-from-sun.png) |
| 灯塔海岸 · 雨燕 GTi 引擎盖 | [查看截图](screenshots/fix-coast-hatch-hood.png) |
| 灯塔海岸 · 临海弯道和灯塔 | [查看截图](screenshots/fix-coast-sea.png) |
