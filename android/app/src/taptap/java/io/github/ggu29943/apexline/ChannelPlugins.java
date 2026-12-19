package io.github.ggu29943.apexline;

import com.getcapacitor.BridgeActivity;

/** TapTap 版：注册 TapTap 登录 + 防沉迷插件。 */
final class ChannelPlugins {
    private ChannelPlugins() {}

    static void register(BridgeActivity activity) {
        activity.registerPlugin(TapCompliancePlugin.class);
    }
}
