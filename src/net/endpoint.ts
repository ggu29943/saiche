// 在线服务地址（幽灵车分享和联机共用）。以后换成自有域名只改这里。
export const ONLINE_API = 'https://apex-ghost-share.apex-ghost-share.workers.dev';

/**
 * 实际使用的地址。本地开发和测试时，可以在网址上加 ?online=http://127.0.0.1:8787 指向本地服务器；
 * 只在页面本身运行于 localhost 时生效，线上网页版和 APK 不受影响。
 */
export function onlineBase() {
  try {
    const local = ['localhost', '127.0.0.1'].includes(location.hostname) && location.protocol === 'http:';
    const override = new URL(location.href).searchParams.get('online');
    if (local && override && /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(override)) return override;
  } catch { /* 非浏览器环境 */ }
  return ONLINE_API;
}
