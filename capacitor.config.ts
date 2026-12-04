import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.ggu29943.apexline',
  appName: '极限线',
  webDir: 'dist',
  plugins: {
    // Capacitor 8 自带的 SystemBars 插件在 MainActivity.onCreate 之后才应用配置，
    // 默认值是显示系统栏，会把 MainActivity 里的隐藏覆盖掉，所以这里必须设为隐藏。
    SystemBars: { hidden: true },
  },
};

export default config;
