import type { CarConfig } from '@/physics/types';
import { ENDLESS_RAIL_SPEED_KMH } from '@/game/endlessRailMotion';

export const carAccelerationSeconds = { hatch: 6.1, coupe: 4.6, rally: 4.7 } as const satisfies Record<CarConfig['id'], number>;

export const S = {
  title: '极限线', titleEn: 'APEX LINE', pressAnyKey: '按任意键开始',
  menu: { drive: '开始驾驶', settings: '设置', help: '操作说明', ghosts: '幽灵车', localBests: '本地最佳成绩' },
  ghosts: {
    title: '幽灵车',
    mine: '分享我的最佳圈', share: '分享', sharing: '上传中…', copy: '复制链接', copyCode: '复制分享码', system: '发送…', copied: '已复制',
    code: (code: string) => `分享码 ${code}`, expires: (date: string) => `${date} 前有效`,
    noRecords: '还没有最佳圈。跑完一圈有效圈就能分享。',
    import: '导入好友幽灵车', codePlaceholder: '输入 6 位分享码或粘贴链接', importAction: '导入', importing: '导入中…',
    imported: (name: string) => `已导入 ${name || '好友'} 的幽灵车`,
    friends: '好友幽灵车', noFriends: '还没有导入好友幽灵车。', remove: '删除', removed: '已删除',
    anonymous: '匿名车手',
    errors: {
      network: '连不上服务器，请检查网络后重试', not_found: '找不到这个分享码，可能已过期或输错了',
      invalid: '这个幽灵车数据损坏了', rate_limited: '操作太频繁，请过一分钟再试', no_ghost: '找不到这一圈的录像',
      too_large: '录像太大，无法分享',
    },
  },
  tap: {
    title: 'TapTap 登录', login: 'TapTap 登录', retry: '重试', switchAccount: '切换账号', exit: '退出游戏',
    busy: '正在连接 TapTap…',
    stuck: '连接 TapTap 时间太长了，点「重试」再试一次。',
    loggedOut: '已退出 TapTap 登录。', account: 'TapTap 账号', logout: '退出登录',
    cloud: '云存档', cloudHint: '把最佳圈、幽灵车、设置和名字头像存到你的 TapTap 账号，换手机或重装后可以恢复。',
    upload: '上传存档', restore: '从云端恢复', restoreConfirm: '再点一次确认恢复',
    cloudChecking: '正在查看云端存档…', cloudNone: '云端还没有存档', cloudAt: (time: string) => `云端存档：${time}`,
    uploading: '上传中…', uploaded: '已上传到云端', downloading: '恢复中…',
    restoreWarn: '恢复会用云端存档替换这台手机上的存档，再点一次确认。', badSave: '云端存档读不出来',
    cloudErrors: { '400001': '上传太频繁了，过一分钟再试', '400006': '网络太慢，上传超时了，请重试', LOGIN: '请先登录 TapTap' } as Record<string, string>,
    cloudFail: (code: string) => `云存档操作失败（${code}），请检查网络后重试`,
    needLogin: '本游戏需要使用 TapTap 账号登录，并按国家规定完成实名认证。',
    loginFail: 'TapTap 登录失败，请检查网络后重试。',
    initFail: (code: number) => `TapTap 服务初始化失败（${code}）。请稍后重试；一直失败的话请到 TapTap 下载最新版本。`,
    realName: '需要完成实名认证才能开始游戏。',
    network: '连接 TapTap 失败，请检查网络后重试。',
    period: '根据国家防沉迷规定，未成年人只能在周五、周六、周日和法定节假日的 20:00–21:00 游戏，当前不在可玩时间。',
    duration: '根据国家防沉迷规定，今天的可玩时间已经用完了。',
    ageLimit: '根据适龄提示，你的年龄暂时不能玩这款游戏。',
  },
  account: {
    title: '本地账号', name: '起个名字', placeholder: '最多 12 个字', confirm: '确定', empty: '名字不能为空',
    hint: '多人比赛和分享幽灵车时别人看到的名字。只存在这台设备上，以后点主菜单右上角可以改。',
    avatar: '头像', upload: '上传头像', removeAvatar: '移除', avatarFailed: '这张图片读不出来，换一张试试',
    noName: '起个名字',
  },
  online: {
    mode: '选择模式', single: '单人', singleHint: '自由练习，挑战自己和好友的幽灵车',
    multi: '多人', multiHint: '创建或加入房间，最多 8 人同场比赛',
    lobby: '多人比赛', playingAs: (name: string) => `当前名字：${name}`,
    create: '创建房间', creating: '创建中…', join: '加入', joining: '加入中…', codePlaceholder: '输入 5 位房间码',
    room: (code: string) => `房间 ${code}`, copyCode: '复制房间码', copied: '已复制房间码',
    players: (n: number) => `玩家 ${n}/8`, host: '房主', you: '我', ready: '已准备', waiting: '未准备', offline: '断线',
    track: '赛道', laps: '圈数', collisions: '碰撞', off: '关', on: '开', lapsValue: (n: number) => `${n} 圈`,
    pickCar: '选车', readyUp: '准备', unready: '取消准备', start: '开始比赛', leave: '离开房间',
    needReady: '等待其他玩家准备', hostStarts: '等待房主开始比赛',
    inRace: '比赛进行中，等待本场结束…',
    loadingOthers: '等待其他玩家加载…',
    lap: (n: number, total: number) => `第 ${Math.min(n, total)}/${total} 圈`,
    positionLabel: '名次', position: (place: number, total: number) => `${place}/${total}`,
    finished: (place: number) => `完成！第 ${place} 名`,
    waitOthers: '等待其他玩家到达终点…',
    quit: '退出比赛', resume: '继续', back: '返回比赛', resumeAll: '继续比赛',
    roomPaused: '房主暂停了比赛', hostPaused: '比赛已暂停', pausing: '正在暂停所有人…', waitHost: '等待房主继续',
    stillRacing: '比赛仍在进行，只有房主能暂停', resumeIn: (s: number) => `${s} 秒后继续`,
    results: '比赛结果', place: '名次', player: '车手', car: '赛车', time: '用时', dnf: '未完成',
    backToRoom: '返回房间',
    reconnecting: '连接中断，正在重连…', disconnected: '与服务器断开连接',
    errors: {
      network: '暂时连不上联机服务器，我没有想到目前的联机方法国内用不了，这不是你的问题，正在处理 QAQ', not_found: '房间不存在，检查房间码是否输错', full: '房间已满（8 人）',
      in_progress: '这个房间正在比赛，等这场结束再加入', rate_limited: '操作太频繁，请过一分钟再试',
      not_host: '只有房主可以操作', not_ready: '还有玩家没准备好', bad_message: '数据出错，请重试',
    },
  },
  opponent: { label: '对手', mine: '我的最佳', none: '无', friend: (name: string, time: string) => `${name} · ${time}` },
  car: { power: '最大功率', torque: '最大扭矩', mass: '整备质量', accel: '0–100 km/h', paint: '涂装',
         drive: { FWD: 'FWD 前驱', RWD: 'RWD 后驱', AWD: 'AWD 四驱' }, confirm: '确认' },
  track: { length: '全长', elevation: '海拔落差', time: { valley: '晨间', coast: '黄昏' }, bests: '最佳圈' },
  nav: { hint: '← → 选择   ↑ ↓ 换色   Enter 确认   Esc 返回', hintTrack: '← → 选择   Enter 开始   Esc 返回' },
  loading: { assets: '加载素材…', mesh: '生成赛道…', terrain: '生成地形…', scenery: '摆放景物…', shaders: '编译着色器…' },
  hud: { lap: (n: number) => `第 ${n} 圈`, versus: (name: string) => `vs ${name}`, last: '上一圈', best: '最佳', kmh: 'km/h', go: 'GO',
         drift: '漂移角', driftEn: 'DRIFT', degrees: (n: number) => n + '°', tailLeft: '车尾向左', tailRight: '车尾向右',
         invalidReset: '本圈无效：已重置车辆', wrongWay: '逆行',
         newBest: (t: string) => `新的个人最佳！${t}`, sector: (i: number) => `S${i}` },
  pause: { title: '已暂停', resume: '继续', restart: '重新开始', settings: '设置', end: '结束练习',
           summary: (n: number, best: string) => `本次已完成 ${n} 圈 · 最佳 ${best}` },
  results: { title: '练习结束', newRecord: '新纪录', lap: '圈', time: '用时', status: '状态',
             valid: '有效', invalid: '无效', noLaps: '尚未完成一圈', again: '再来一次', menu: '返回主菜单' },
  settings: { title: '设置', quality: '画质', q: { auto: '自动', low: '低', medium: '中', high: '高' },
              assists: '驾驶辅助', abs: 'ABS 防抱死', tcs: 'TCS 牵引力控制', esc: 'ESC 车身稳定', autoGear: '自动挡',
              driftAssist: '漂移辅助', driftHint: (speed: number) => `达到 ${speed} km/h，转向时点手刹起漂。\n补油维持，反打收漂。角度越大掉速越快。`,
              steerAssist: '转向辅助', keyboard: '键盘', gamepad: '手柄', touch: '触屏',
              display: '显示', camera: '默认视角', cam: { chase: '追尾', chaseFar: '远追尾', hood: '引擎盖', bumper: '保险杠', free: '自由视角' },
              endlessRail: '无限直道列车', rail: {
                train: `蒸汽机车 · ${ENDLESS_RAIL_SPEED_KMH.train} km/h`,
                highSpeed: `动车 · ${ENDLESS_RAIL_SPEED_KMH.highSpeed} km/h`,
              },
              ghost: '幽灵车', volume: '音量', master: '总音量', engine: '引擎', effects: '音效', music: '音乐',
              note: '画质中的地形精度与景物数量在下次加载赛道时生效', back: '返回' },
  help: {
    title: '操作说明',
    keyboard: [['W / ↑', '油门'], ['S / ↓', '刹车 / 倒车'], ['A D / ← →', '转向'], ['空格', '手刹'], ['Q / E', '降档 / 升档（手动挡）'],
               ['C', '切换视角（自由视角可拖动）'], ['R', '重置车辆'], ['G', '幽灵车开关'], ['Esc / P', '暂停']],
    gamepad: [['左摇杆', '转向'], ['RT', '油门'], ['LT', '刹车 / 倒车'], ['A', '手刹'], ['LB / RB', '降档 / 升档'],
              ['Y', '切换视角'], ['X', '重置车辆'], ['View', '幽灵车开关'], ['Menu', '暂停']],
    touch: [['左下「‹‹」「››」', '按住左转 / 右转'], ['右下「油门」', '油门'], ['右下「刹车」', '刹车 / 倒车'], ['「手刹」', '手刹'],
            ['顶部中间按钮', '暂停 / 视角 / 重置（自由视角拖动空白处）'], ['设置 → 触屏布局', '转向方式、按键位置与大小']],
    credits: '引擎声：engine-sim（AngeTheGreat，MIT）经 tesla-pi 渲染（BSD-3-Clause）· 音效：Freesound（CC0）· 音乐：《追逐落日》',
  },
  touch: {
    start: '轻触开始', throttle: '油门', brake: '刹车', handbrake: '手刹', steer: '转向条', steerKeys: '转向键',
    pause: '暂停', camera: '切换视角', reset: '重置车辆',
    throttleSub: 'THROTTLE', brakeSub: 'BRAKE', drag: '拖动转向',
    left: '左转', right: '右转', leftGlyph: '‹‹', rightGlyph: '››',
  },
  rotate: '请将设备横过来',
  graphics: { restoring: '图形已重置，正在恢复…', failed: '图形恢复失败，请重新加载页面。' },
  empty: '—',
} as const;

export const touchEditorStrings = {
  title: '触屏布局', edit: '编辑布局', hint: '拖动移动 · 拖角缩放 · 自动吸附网格',
  reset: '重置默认', mirror: '左右镜像', done: '完成 ✓', selected: '已选中',
  overlap: '位置重叠', lap: '圈速', speed: '速度表',
  scale: '大小', opacity: '不透明度', steerMode: '转向方式', bar: '拖动条', buttons: '左右按键',
  label: (name: string, percent: number) => `${name} · ${percent} %`,
} as const;

export const updateStrings = {
  // 只有 z 变：不显示版本号；x 或 y 变：显示 vX.Y。
  patch: '检测到新的补丁', release: (name: string) => `检测到新版本 v${name}`,
  download: '下载', close: '关闭此提示',
  title: '版本', current: (version: string) => `当前版本 v${version}`,
  check: '检查更新', checking: '正在检查…', latest: '已是最新版本',
  failed: '检查失败，请确认网络后重试',
} as const;

export const statsStrings = {
  label: '性能统计',
  metrics: ['FPS', '画质', 'draw calls', '三角面', '物理步数'],
} as const;

export const menuStrings = {
  pressAnyKeyEn: 'PRESS ANY KEY',
  introTouchStart: '轻触屏幕开始',
  tracksAndCars: '3 TRACKS · 3 CARS',
  timeAttack: 'TIME ATTACK',
  move: '选择',
  adjust: '调整',
  confirm: '确认',
  back: '返回',
  nextSection: '下一项',
  selectKeys: '↑ ↓',
  adjustKeys: '← →',
  confirmKey: 'Enter',
  backKey: 'Esc',
  km: 'km',
} as const;

export const selectionStrings = {
  car: '选择车辆', track: '选择赛道', previous: '上一项', next: '下一项', changeCar: '选车', changePaint: '换色',
  confirm: '确认 ›', paintNumber: (n: number) => '涂装 ' + n,
} as const;

export const loadingStrings = {
  starting: '即将出发 · TIME ATTACK', rpm: '×1000 RPM', tip: 'TIP',
  tips: {
    FWD: '前驱车入弯前收油，等车头对准出弯方向，再逐渐加速。',
    RWD: '后驱车出弯时逐渐松开方向，同时平顺加油，让后轮保持抓地。',
    AWD: '四驱车出弯牵引力强，入弯前仍需先把速度降下来。',
  },
} as const;
