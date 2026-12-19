package io.github.ggu29943.apexline;

import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // 渠道专属插件（TapTap 版的登录 + 防沉迷）要在 super.onCreate 之前注册。
        ChannelPlugins.register(this);
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        hideSystemBars();

        if (getBridge() != null) {
            getBridge().getWebView().setBackgroundColor(getColor(R.color.apex_background));
        }
    }

    // 从后台切回、收起通知栏或弹窗关闭后，系统会把状态栏和导航栏重新显示出来，
    // 所以每次窗口重新获得焦点都再隐藏一次（启动时的隐藏由 capacitor.config.ts 的 SystemBars.hidden 负责）。
    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    private void hideSystemBars() {
        Window window = getWindow();
        WindowInsetsControllerCompat insets = WindowCompat.getInsetsController(window, window.getDecorView());
        insets.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        insets.hide(WindowInsetsCompat.Type.systemBars());
    }
}
