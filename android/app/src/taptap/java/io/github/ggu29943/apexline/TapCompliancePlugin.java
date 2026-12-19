package io.github.ggu29943.apexline;

import android.app.Activity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.taptap.sdk.compliance.TapTapCompliance;
import com.taptap.sdk.compliance.TapTapComplianceCallback;
import com.taptap.sdk.compliance.option.TapTapComplianceOptions;
import com.taptap.sdk.core.TapTapRegion;
import com.taptap.sdk.core.TapTapSdk;
import com.taptap.sdk.core.TapTapSdkOptions;
import com.taptap.sdk.initializer.api.TapInitCallback;
import com.taptap.sdk.kit.internal.callback.TapTapCallback;
import com.taptap.sdk.kit.internal.exception.TapTapException;
import com.taptap.sdk.login.Scopes;
import com.taptap.sdk.login.TapTapAccount;
import com.taptap.sdk.login.TapTapLogin;
import java.util.Map;

/**
 * TapTap 登录 + 防沉迷（合规认证），只在 TapTap 版里注册。
 *
 * 网页端调用 start()：初始化 SDK → 没登录就弹 TapTap 登录 → 用 openId 启动防沉迷。
 * 结果都通过 "tap" 事件推给网页：
 *   { kind: "init-fail", code, message }   SDK 初始化失败（多半是包名/签名和后台不一致）
 *   { kind: "login-cancel" }               玩家关掉了登录
 *   { kind: "login-fail", message }        登录出错
 *   { kind: "compliance", code }           防沉迷回调，码见 ComplianceMessage（500 可以玩，其余见网页端说明）
 * 防沉迷回调在游戏过程中也可能再来（比如到点了 1050），所以用事件而不是一次性返回值。
 */
@CapacitorPlugin(name = "TapCompliance")
public class TapCompliancePlugin extends Plugin {
    // 后台「游戏服务 → 应用配置」里的值。这两个会打包进 APK，本来就不是机密；Server Secret 不能放这里。
    private static final String CLIENT_ID = "suoemalrineqb43bsc";
    private static final String CLIENT_TOKEN = "qLP5QRcyLUmYPq2rYi55WEQaGkAgK1u8hgUQVcuc";

    private boolean initStarted;
    private boolean initDone;
    private boolean startupRunning;
    private Runnable afterInit;

    private final TapTapComplianceCallback complianceCallback = new TapTapComplianceCallback() {
        @Override
        public void onComplianceResult(int code, Map<String, ?> extra) {
            startupRunning = false;
            JSObject event = new JSObject();
            event.put("kind", "compliance");
            event.put("code", code);
            notifyListeners("tap", event);
        }
    };

    @Override
    public void load() {
        TapTapCompliance.registerComplianceCallback(complianceCallback);
    }

    @Override
    protected void handleOnDestroy() {
        TapTapCompliance.unregisterComplianceCallback(complianceCallback);
    }

    @PluginMethod
    public void start(PluginCall call) {
        call.resolve();
        runOnMain(() -> ensureInit(this::loginThenStartup));
    }

    /** 防沉迷里点了「切换账号」或回调要求重新登录时：退出当前账号，再走一遍 start。 */
    @PluginMethod
    public void switchAccount(PluginCall call) {
        call.resolve();
        runOnMain(() -> {
            TapTapCompliance.exit();
            TapTapLogin.logout();
            startupRunning = false;
            ensureInit(this::loginThenStartup);
        });
    }

    private void runOnMain(Runnable task) {
        Activity activity = getActivity();
        if (activity != null) activity.runOnUiThread(task);
    }

    private void ensureInit(Runnable next) {
        if (initDone) { next.run(); return; }
        afterInit = next;
        if (initStarted) return;
        initStarted = true;
        TapTapSdk.addInitCallback(new TapInitCallback() {
            @Override
            public void onInitSuccess() {
                runOnMain(() -> {
                    initDone = true;
                    Runnable task = afterInit;
                    afterInit = null;
                    if (task != null) task.run();
                });
            }

            @Override
            public void onInitFail(int code, String message) {
                initStarted = false;
                JSObject event = new JSObject();
                event.put("kind", "init-fail");
                event.put("code", code);
                event.put("message", message);
                notifyListeners("tap", event);
            }
        });
        TapTapSdkOptions options = new TapTapSdkOptions(CLIENT_ID, CLIENT_TOKEN, TapTapRegion.CN, BuildConfig.VERSION_NAME);
        // 不显示防沉迷弹窗里的「切换账号」按钮；年龄段授权保持默认（开启）。
        TapTapComplianceOptions compliance = new TapTapComplianceOptions(false, true);
        TapTapSdk.init(getContext(), options, compliance);
    }

    private void loginThenStartup() {
        TapTapAccount account = TapTapLogin.getCurrentTapAccount();
        if (account != null) { startup(account); return; }
        Activity activity = getActivity();
        if (activity == null) return;
        TapTapLogin.loginWithScopes(activity, new String[] { Scopes.SCOPE_BASIC_INFO }, new TapTapCallback<TapTapAccount>() {
            @Override
            public void onSuccess(TapTapAccount result) {
                runOnMain(() -> startup(result));
            }

            @Override
            public void onCancel() {
                JSObject event = new JSObject();
                event.put("kind", "login-cancel");
                notifyListeners("tap", event);
            }

            @Override
            public void onFail(TapTapException error) {
                JSObject event = new JSObject();
                event.put("kind", "login-fail");
                event.put("message", String.valueOf(error.getMessage()));
                notifyListeners("tap", event);
            }
        });
    }

    private void startup(TapTapAccount account) {
        // 官方要求：上一次 startup 的结果回来之前不要再调。
        if (startupRunning) return;
        Activity activity = getActivity();
        if (activity == null) return;
        startupRunning = true;
        TapTapCompliance.startup(activity, account.getOpenId());
    }
}
