// 在线服务地址（幽灵车分享和联机共用）。以后换成自有域名只改这里。
export const ONLINE_API = 'https://apex-ghost-share.apex-ghost-share.workers.dev';

/**
 * 实际使用的地址。本地开发和测试时，可以在网址上加 ?online=http://127.0.0.1:8787 指向本地服务器；
 * 只在页面本身运行于 localhost 时生效，线上网页版和 APK 不受影响。
 */
/**
 * 联机房间服务器。填了就用它（国内的 TapTap 云引擎），空着就和幽灵车分享共用 ONLINE_API（Cloudflare）。
 * 本地测试时网址上的 ?online= 对两者都生效。
 */
export const ROOMS_API = '';

export function roomsBase() {
  const base = onlineBase();
  return base === ONLINE_API && ROOMS_API ? ROOMS_API : base;
}

export function onlineBase() {
  try {
    const local = ['localhost', '127.0.0.1'].includes(location.hostname) && location.protocol === 'http:';
    const override = new URL(location.href).searchParams.get('online');
    if (local && override && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(override)) return override;
  } catch { /* 非浏览器环境 */ }
  return ONLINE_API;
}

/** 是否尝试玩家之间直连（测试时可以加 ?p2p=0 关掉，只走中转）。 */
export function directAllowed() {
  try { if (new URL(location.href).searchParams.get('p2p') === '0') return false; } catch { /* 非浏览器环境 */ }
  return typeof RTCPeerConnection === 'function';
}
