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
import com.taptap.sdk.cloudsave.ArchiveData;
import com.taptap.sdk.cloudsave.ArchiveMetadata;
import com.taptap.sdk.cloudsave.TapTapCloudSave;
import com.taptap.sdk.cloudsave.internal.TapCloudSaveRequestCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.List;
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

    // SDK 的初始化和防沉迷会话属于整个进程，不属于某一个插件实例：退出游戏后系统常常保留进程，
    // 再打开时 Activity 和插件都是新的，但 SDK 已经初始化过、不会再回调 onInitSuccess。所以这两个状态放在静态变量里。
    private static boolean initStarted;
    private static boolean initDone;
    private static boolean complianceStarted;
    private boolean startupRunning;
    // 初始化完成后要做的事。也是静态的：进程里初始化还没回话时换了新的插件实例，新实例的任务也要接得上。
    private static Runnable afterInit;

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

    // 回调只能在 SDK 初始化完成之后注册，否则 SDK 报「当前应用还未初始化」，之后防沉迷结果就传不回来。
    private boolean callbackRegistered;

    private void registerCallback() {
        if (callbackRegistered) return;
        TapTapCompliance.registerComplianceCallback(complianceCallback);
        callbackRegistered = true;
    }

    /** 重新走一遍防沉迷（不退出 TapTap 账号）：卡住超时后网页端点「重试」时调用。 */
    @PluginMethod
    public void restart(PluginCall call) {
        call.resolve();
        runOnMain(() -> {
            if (complianceStarted) TapTapCompliance.exit();
            complianceStarted = false;
            startupRunning = false;
            ensureInit(this::loginThenStartup);
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (callbackRegistered) TapTapCompliance.unregisterComplianceCallback(complianceCallback);
        callbackRegistered = false;
    }

    @PluginMethod
    public void start(PluginCall call) {
        call.resolve();
        runOnMain(() -> ensureInit(this::loginThenStartup));
    }

    /** 玩家在游戏里点「退出 TapTap 登录」：结束防沉迷、清掉本机的登录缓存。之后网页端盖回登录遮罩。 */
    @PluginMethod
    public void logout(PluginCall call) {
        runOnMain(() -> {
            if (initDone) {
                if (complianceStarted) TapTapCompliance.exit();
                TapTapLogin.logout();
            }
            complianceStarted = false;
            startupRunning = false;
            call.resolve();
        });
    }

    /** 防沉迷里点了「切换账号」或回调要求重新登录时：退出当前账号，再走一遍 start。 */
    @PluginMethod
    public void switchAccount(PluginCall call) {
        call.resolve();
        runOnMain(() -> {
            TapTapCompliance.exit();
            TapTapLogin.logout();
            complianceStarted = false;
            startupRunning = false;
            ensureInit(this::loginThenStartup);
        });
    }

    private void runOnMain(Runnable task) {
        Activity activity = getActivity();
        if (activity != null) activity.runOnUiThread(task);
    }

    private void ensureInit(Runnable task) {
        Runnable next = () -> { registerCallback(); task.run(); };
        if (initDone) { next.run(); return; }
        afterInit = next;
        if (initStarted) return;
        initStarted = true;
        TapTapSdk.addInitCallback(new TapInitCallback() {
            @Override
            public void onInitSuccess() {
                initDone = true;
                runOnMain(() -> {
                    Runnable pending = afterInit;
                    afterInit = null;
                    if (pending != null) pending.run();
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
        // 进程里还留着上一次的防沉迷会话（游戏退出但进程没被杀）时，先结束它，否则新的 startup 可能收不到回调。
        if (complianceStarted) TapTapCompliance.exit();
        complianceStarted = true;
        TapTapCompliance.startup(activity, account.getOpenId());
    }

    // ===== 云存档（1.4.1）：只存一份，名字固定；网页端把整个本地存档打成 JSON 交过来。 =====
    // 存档名只能用英文、数字、_ 和 -（官方限制）。
    private static final String ARCHIVE_NAME = "apexline_save";

    /** 云端存档的情况：{ exists, modifiedTime(毫秒，可能 -1), summary }。 */
    @PluginMethod
    public void cloudInfo(PluginCall call) {
        withArchive(call, archive -> {
            JSObject result = new JSObject();
            result.put("exists", archive != null);
            if (archive != null) {
                result.put("modifiedTime", archive.getModifiedTime());
                result.put("summary", archive.getSummary());
            }
            call.resolve(result);
        });
    }

    /** 上传：{ data: JSON 字符串, summary: 给人看的说明 }。云端已有就覆盖，没有就新建。 */
    @PluginMethod
    public void cloudUpload(PluginCall call) {
        String data = call.getString("data");
        String summary = call.getString("summary", "极限线存档");
        if (data == null) { call.reject("no data"); return; }
        File file = new File(getContext().getCacheDir(), "apexline-cloud.json");
        try (FileOutputStream out = new FileOutputStream(file)) {
            out.write(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception error) {
            call.reject("write failed", error);
            return;
        }
        ArchiveMetadata metadata = new ArchiveMetadata(ARCHIVE_NAME, summary.isEmpty() ? "极限线存档" : summary, "", 0);
        withArchive(call, archive -> {
            TapCloudSaveRequestCallback done = new RequestCallback(call) {
                @Override public void onArchiveCreated(ArchiveData result) { finish(result); }
                @Override public void onArchiveUpdated(ArchiveData result) { finish(result); }
                private void finish(ArchiveData result) {
                    file.delete();
                    JSObject out = new JSObject();
                    out.put("modifiedTime", result.getModifiedTime());
                    call.resolve(out);
                }
            };
            if (archive == null) TapTapCloudSave.createArchive(metadata, file.getAbsolutePath(), null, done);
            else TapTapCloudSave.updateArchive(archive.getUuid(), metadata, file.getAbsolutePath(), null, done);
        });
    }

    /** 下载：{ data: JSON 字符串 }；云端没有存档时 data 为 null。 */
    @PluginMethod
    public void cloudDownload(PluginCall call) {
        withArchive(call, archive -> {
            if (archive == null) { call.resolve(new JSObject()); return; }
            TapTapCloudSave.getArchiveData(archive.getUuid(), archive.getFileId(), new RequestCallback(call) {
                @Override public void onArchiveDataResult(byte[] bytes) {
                    JSObject out = new JSObject();
                    out.put("data", new String(bytes, StandardCharsets.UTF_8));
                    call.resolve(out);
                }
            });
        });
    }

    private interface ArchiveTask { void run(ArchiveData archive); }

    /** 先确认已登录，再查存档列表，找到名字对的那一份（没有就传 null）。 */
    private void withArchive(PluginCall call, ArchiveTask task) {
        runOnMain(() -> {
            if (!initDone || TapTapLogin.getCurrentTapAccount() == null) { call.reject("not logged in", "LOGIN"); return; }
            TapTapCloudSave.getArchiveList(new RequestCallback(call) {
                @Override public void onArchiveListResult(List<ArchiveData> list) {
                    ArchiveData found = null;
                    for (ArchiveData item : list) {
                        if (ARCHIVE_NAME.equals(item.getName()) && (found == null || item.getModifiedTime() > found.getModifiedTime())) found = item;
                    }
                    ArchiveData archive = found;
                    runOnMain(() -> task.run(archive));
                }
            });
        });
    }

    /** 默认什么都不做的请求回调；出错时把错误码交给网页端（400001 上传太频繁等）。 */
    private static class RequestCallback implements TapCloudSaveRequestCallback {
        private final PluginCall call;
        RequestCallback(PluginCall call) { this.call = call; }
        @Override public void onArchiveCreated(ArchiveData archive) {}
        @Override public void onArchiveUpdated(ArchiveData archive) {}
        @Override public void onArchiveDeleted(ArchiveData archive) {}
        @Override public void onArchiveListResult(List<ArchiveData> list) {}
        @Override public void onArchiveDataResult(byte[] data) {}
        @Override public void onArchiveCoverResult(byte[] cover) {}
        @Override public void onRequestError(int code, String message) { call.reject(String.valueOf(message), String.valueOf(code)); }
    }
}
