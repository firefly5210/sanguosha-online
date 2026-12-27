package com.sgs.online;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JsPromptResult;
import android.webkit.JsResult;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicInteger;

public class MainActivity extends Activity {
    private static final String PREFS_NAME = "sgs_launcher_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String KEY_CLOUD_URL = "cloud_url";
    private static final String KEY_KNOWN_URLS = "known_urls";
    private static final int MAX_KNOWN_URLS = 10;
    private static final int DEFAULT_PORT = 3000;
    private static final int SCAN_THREADS = 32;

    // Seed common LAN/UU addresses so switching networks finds the PC instantaneously
    private static final String[] SEED_CANDIDATES = new String[]{
            "http://172.19.163.3:3000",
            "http://172.19.163.2:3000",
            "http://192.168.2.174:3000",
            "http://10.150.172.243:3000"
    };

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final AtomicInteger scanGen = new AtomicInteger(0);

    private WebView webView;
    private LinearLayout loadingOverlay;
    private TextView loadingStatusText;
    private LinearLayout errorOverlay;
    private TextView errorDetailText;
    private SharedPreferences prefs;

    private String currentUrl = "";
    private long lastBackPressMs = 0L;
    private boolean pageLoadedSuccessfully = false;
    private boolean autoScanTriedForCurrentLoad = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }

        prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        currentUrl = prefs.getString(KEY_SERVER_URL, "");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#110f0d"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#110f0d"));
        configureWebView(webView);
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        loadingOverlay = buildLoadingOverlay();
        loadingOverlay.setVisibility(View.GONE);
        root.addView(loadingOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        errorOverlay = buildErrorOverlay();
        errorOverlay.setVisibility(View.GONE);
        root.addView(errorOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        setContentView(root);
        applyImmersiveMode();

        // Deep-link override: sgs://play?url=...
        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && data.getQueryParameter("url") != null) {
            String candidate = normalizeUrl(data.getQueryParameter("url"));
            if (!candidate.isEmpty()) {
                saveUrl(candidate);
                loadGameUrl(candidate, false);
                return;
            }
        }

        startAutoDiscover(true);
    }

    private void configureWebView(WebView wv) {
        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setTextZoom(100);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        wv.setOverScrollMode(View.OVER_SCROLL_NEVER);
        wv.setVerticalScrollBarEnabled(false);
        wv.setHorizontalScrollBarEnabled(false);

        wv.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (!url.startsWith("about:")) {
                    pageLoadedSuccessfully = true;
                }
                applyImmersiveMode();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                super.onReceivedError(view, request, error);
                if (request.isForMainFrame()) {
                    CharSequence desc = error != null ? error.getDescription() : "无法连接到服务器";
                    if (!autoScanTriedForCurrentLoad) {
                        autoScanTriedForCurrentLoad = true;
                        startAutoDiscover(false);
                    } else {
                        showErrorOverlay(desc.toString());
                    }
                }
            }
        });

        wv.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("提示")
                        .setMessage(message)
                        .setPositiveButton("确定", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String message, final JsResult result) {
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("确认")
                        .setMessage(message)
                        .setPositiveButton("确定", (d, w) -> result.confirm())
                        .setNegativeButton("取消", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsPrompt(WebView view, String url, String message, String defaultValue, final JsPromptResult result) {
                final EditText input = new EditText(MainActivity.this);
                input.setText(defaultValue);
                input.setSelectAllOnFocus(true);
                new AlertDialog.Builder(MainActivity.this)
                        .setTitle("提示")
                        .setMessage(message)
                        .setView(input)
                        .setPositiveButton("确定", (d, w) -> result.confirm(input.getText().toString()))
                        .setNegativeButton("取消", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }
        });
    }

    private LinearLayout buildLoadingOverlay() {
        LinearLayout overlay = new LinearLayout(this);
        overlay.setOrientation(LinearLayout.VERTICAL);
        overlay.setGravity(Gravity.CENTER);
        overlay.setBackgroundColor(Color.parseColor("#18120c"));
        int pad = dp(24);
        overlay.setPadding(pad, pad, pad, pad);

        TextView badge = new TextView(this);
        badge.setText("殺");
        badge.setTextColor(Color.parseColor("#ffe699"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        badge.setTypeface(Typeface.SERIF, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#7a1814"));
        badgeBg.setCornerRadius(dp(12));
        badgeBg.setStroke(dp(2), Color.parseColor("#f3d485"));
        badge.setBackground(badgeBg);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(dp(58), dp(58));
        badgeLp.bottomMargin = dp(12);
        overlay.addView(badge, badgeLp);

        ProgressBar spinner = new ProgressBar(this);
        spinner.setIndeterminate(true);
        LinearLayout.LayoutParams spinLp = new LinearLayout.LayoutParams(dp(34), dp(34));
        spinLp.bottomMargin = dp(10);
        overlay.addView(spinner, spinLp);

        loadingStatusText = new TextView(this);
        loadingStatusText.setText("正在自动连接三国杀服务器…");
        loadingStatusText.setTextColor(Color.parseColor("#ffe599"));
        loadingStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        loadingStatusText.setTypeface(Typeface.DEFAULT_BOLD);
        loadingStatusText.setGravity(Gravity.CENTER);
        overlay.addView(loadingStatusText);

        Button manualBtn = makeStyledButton("手动输入 / 云端地址", "#2b2016", "#f3e6cc");
        manualBtn.setOnClickListener(v -> {
            scanGen.incrementAndGet();
            showServerDialog();
        });
        LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        btnLp.topMargin = dp(14);
        overlay.addView(manualBtn, btnLp);

        return overlay;
    }

    private LinearLayout buildErrorOverlay() {
        LinearLayout overlay = new LinearLayout(this);
        overlay.setOrientation(LinearLayout.VERTICAL);
        overlay.setGravity(Gravity.CENTER);
        overlay.setBackgroundColor(Color.parseColor("#18120c"));
        int pad = dp(20);
        overlay.setPadding(pad, pad, pad, pad);

        TextView badge = new TextView(this);
        badge.setText("殺");
        badge.setTextColor(Color.parseColor("#ffe699"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        badge.setTypeface(Typeface.SERIF, Typeface.BOLD);
        badge.setGravity(Gravity.CENTER);
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#7a1814"));
        badgeBg.setCornerRadius(dp(12));
        badgeBg.setStroke(dp(2), Color.parseColor("#f3d485"));
        badge.setBackground(badgeBg);
        LinearLayout.LayoutParams badgeLp = new LinearLayout.LayoutParams(dp(54), dp(54));
        badgeLp.bottomMargin = dp(10);
        overlay.addView(badge, badgeLp);

        TextView title = new TextView(this);
        title.setText("未找到在线的三国杀服务器");
        title.setTextColor(Color.parseColor("#ffe599"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        overlay.addView(title);

        errorDetailText = new TextView(this);
        errorDetailText.setTextColor(Color.parseColor("#d8c8a8"));
        errorDetailText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        errorDetailText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams detailLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        detailLp.topMargin = dp(6);
        detailLp.bottomMargin = dp(14);
        overlay.addView(errorDetailText, detailLp);

        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);

        Button scanBtn = makeStyledButton("重新自动扫描", "#b88936", "#1a120a");
        scanBtn.setOnClickListener(v -> startAutoDiscover(true));
        btnRow.addView(scanBtn, makeBtnLp());

        Button customBtn = makeStyledButton("设置云端 / 手动地址", "#362719", "#ffe599");
        customBtn.setOnClickListener(v -> showServerDialog());
        btnRow.addView(customBtn, makeBtnLp());

        overlay.addView(btnRow);
        return overlay;
    }

    private void startAutoDiscover(final boolean tryKnownFirst) {
        final int gen = scanGen.incrementAndGet();
        errorOverlay.setVisibility(View.GONE);
        loadingOverlay.setVisibility(View.VISIBLE);
        loadingStatusText.setText("正在自动连接三国杀服务器…");

        final String savedUrl = prefs.getString(KEY_SERVER_URL, "");
        final String cloudUrl = prefs.getString(KEY_CLOUD_URL, "");
        final List<String> knownUrls = loadKnownUrls();

        new Thread(() -> {
            // Stage 1: Check cloud HTTPS URL + last URL + remembered host list in parallel/priority
            if (tryKnownFirst) {
                if (!cloudUrl.isEmpty()) {
                    postStatus(gen, "正在连接云端服务器：" + cloudUrl);
                    if (probeHealthz(cloudUrl, 2400)) {
                        onServerFound(gen, cloudUrl, "已连接云端服务器");
                        return;
                    }
                }
                if (!savedUrl.isEmpty() && !savedUrl.equals(cloudUrl)) {
                    postStatus(gen, "正在尝试上次地址：" + savedUrl);
                    int timeout = savedUrl.startsWith("https://") ? 2200 : 900;
                    if (probeHealthz(savedUrl, timeout)) {
                        onServerFound(gen, savedUrl, "已连接上次服务器");
                        return;
                    }
                }
            }

            if (isStale(gen)) return;

            SubnetScanPlan plan = collectLocalSubnets();

            // Stage 2: Fast parallel probe of all remembered + seed LAN/UU URLs (handles /16 Wi-Fi too!)
            List<String> quickCandidates = new ArrayList<>();
            Set<String> seen = new LinkedHashSet<>();
            for (String u : knownUrls) {
                if (u.startsWith("http://") && !isOwnUrl(u, plan.ownIps) && seen.add(u)) {
                    quickCandidates.add(u);
                }
            }
            for (String u : SEED_CANDIDATES) {
                if (!isOwnUrl(u, plan.ownIps) && seen.add(u)) {
                    quickCandidates.add(u);
                }
            }
            if (!quickCandidates.isEmpty()) {
                postStatus(gen, "正在快速探测常用 UU / Wi-Fi 地址…");
                String quickHit = probeUrlsParallel(gen, quickCandidates, 750, 900);
                if (quickHit != null) {
                    onServerFound(gen, quickHit, "已自动连接：" + quickHit);
                    return;
                }
            }

            if (isStale(gen)) return;

            // Stage 3: Subnet scanning (with UU tun* priority + explicit 172.19.163.x fallback if VPN active)
            if (plan.subnets.isEmpty()) {
                postError(gen,
                        "未检测到 UU 虚拟网卡或 Wi-Fi 局域网。\n"
                                + "1) 若使用局域网联机，请确认电脑已启动「启动三国杀.bat」且连同一 UU / Wi-Fi；\n"
                                + "2) 若不想开电脑，可点下方填入云端 HTTPS 地址（Render/Zeabur）。"
                );
                return;
            }

            String subnetSummary = joinSubnets(plan.subnets);
            // Wave 1: low IPs (.1 ~ .25) with relaxed timeout for UU Wintun wake-up
            postStatus(gen, "正在自动扫描：" + subnetSummary + "（常用 IP）");
            String found = scanSubnetsRange(gen, plan, 1, 25, 700, 900);
            if (found != null) {
                onServerFound(gen, found, "已自动适配：" + found);
                return;
            }

            if (isStale(gen)) return;

            // Wave 2: full /24 (.26 ~ .254)
            postStatus(gen, "正在深度扫描网段：" + subnetSummary + " …");
            found = scanSubnetsRange(gen, plan, 26, 254, 380, 550);
            if (found != null) {
                onServerFound(gen, found, "已自动适配：" + found);
                return;
            }

            // Wave 3: if a UU/VPN tunnel is active, pause briefly & retry Wave 1 once (covers initial handshake)
            if (plan.hasTunnel && !isStale(gen)) {
                postStatus(gen, "UU 隧道握手重试中…");
                try {
                    Thread.sleep(600);
                } catch (InterruptedException ignored) {
                    return;
                }
                found = scanSubnetsRange(gen, plan, 1, 25, 850, 1000);
                if (found != null) {
                    onServerFound(gen, found, "已自动适配：" + found);
                    return;
                }
            }

            String vpnHint = plan.hasTunnel
                    ? "检测到 UU/VPN 隧道，但对方尚未开启 3000 端口服务或不在同一联机房间。"
                    : "当前未检测到 UU 虚拟网卡（tun），仅扫描了 Wi-Fi 网段；若在校园网/AP 隔离 Wi-Fi 下，请双方开启 UU 或改用云端 HTTPS 地址。";

            postError(gen,
                    "已扫描：" + subnetSummary + "\n"
                            + vpnHint + "\n"
                            + "提示：请确认电脑端已运行「启动三国杀.bat」（或已部署到 Render 云端）。"
            );
        }, "sgs-auto-discover").start();
    }

    private boolean isOwnUrl(String url, Set<String> ownIps) {
        try {
            String host = Uri.parse(url).getHost();
            return host != null && ownIps.contains(host);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static final class SubnetEntry {
        final String label;
        final String prefix; // e.g. "172.19.163."
        final int priority;

        SubnetEntry(String label, String prefix, int priority) {
            this.label = label;
            this.prefix = prefix;
            this.priority = priority;
        }
    }

    private static final class SubnetScanPlan {
        final List<SubnetEntry> subnets = new ArrayList<>();
        final Set<String> ownIps = new HashSet<>();
        boolean hasTunnel = false;
    }

    private SubnetScanPlan collectLocalSubnets() {
        SubnetScanPlan plan = new SubnetScanPlan();
        Set<String> seenPrefixes = new LinkedHashSet<>();

        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            if (ifaces == null) return plan;

            while (ifaces.hasMoreElements()) {
                NetworkInterface nif = ifaces.nextElement();
                if (!nif.isUp() || nif.isLoopback()) continue;

                String name = nif.getName() != null ? nif.getName().toLowerCase(Locale.ROOT) : "";
                if (name.startsWith("rmnet") || name.startsWith("ccmni")
                        || name.startsWith("pdp") || name.startsWith("wwan")
                        || name.startsWith("dummy")) {
                    continue;
                }

                boolean isTunnel = name.startsWith("tun") || name.startsWith("ppp") || name.startsWith("tap");
                if (isTunnel) {
                    plan.hasTunnel = true;
                }

                for (InterfaceAddress ifAddr : nif.getInterfaceAddresses()) {
                    InetAddress addr = ifAddr.getAddress();
                    if (!(addr instanceof Inet4Address)) continue;
                    String ip = addr.getHostAddress();
                    if (ip == null || addr.isLoopbackAddress() || addr.isLinkLocalAddress()) continue;

                    plan.ownIps.add(ip);
                    if (!isPrivateLanIpv4(ip)) continue;

                    int lastDot = ip.lastIndexOf('.');
                    if (lastDot <= 0) continue;
                    String prefix = ip.substring(0, lastDot + 1);
                    if (seenPrefixes.contains(prefix)) continue;
                    seenPrefixes.add(prefix);

                    int maskLen = ifAddr.getNetworkPrefixLength();
                    int priority;
                    String label;
                    if (isTunnel) {
                        priority = ip.startsWith("172.") ? 0 : 1;
                        label = "UU/VPN(" + prefix + "x)";
                    } else if (name.startsWith("wlan") || name.startsWith("wifi")) {
                        priority = 2;
                        label = "Wi-Fi(" + prefix + "x" + (maskLen > 0 && maskLen < 24 ? "/" + maskLen : "") + ")";
                    } else {
                        priority = 3;
                        label = name + "(" + prefix + "x)";
                    }
                    plan.subnets.add(new SubnetEntry(label, prefix, priority));
                }
            }
        } catch (Exception ignored) {
        }

        // Android 12–14 can occasionally omit secondary alias `tun0:1` from Java enumeration;
        // if any VPN/tunnel is up, ensure UU's 172.19.163.x subnet is always included.
        if (plan.hasTunnel && !seenPrefixes.contains("172.19.163.")) {
            plan.subnets.add(new SubnetEntry("UU(172.19.163.x)", "172.19.163.", 0));
            seenPrefixes.add("172.19.163.");
        }

        Collections.sort(plan.subnets, (a, b) -> Integer.compare(a.priority, b.priority));
        return plan;
    }

    private boolean isPrivateLanIpv4(String ip) {
        if (ip.startsWith("192.168.")) return true;
        if (ip.startsWith("10.")) return true;
        if (ip.startsWith("172.")) {
            String[] parts = ip.split("\\.");
            if (parts.length == 4) {
                try {
                    int second = Integer.parseInt(parts[1]);
                    return second >= 16 && second <= 31;
                } catch (NumberFormatException ignored) {
                }
            }
        }
        return false;
    }

    private String joinSubnets(List<SubnetEntry> subnets) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < subnets.size(); i++) {
            if (i > 0) sb.append("、");
            sb.append(subnets.get(i).label);
        }
        return sb.toString();
    }

    private String scanSubnetsRange(
            int gen,
            SubnetScanPlan plan,
            int startHost,
            int endHost,
            int connectTimeoutMs,
            int readTimeoutMs
    ) {
        List<String> candidates = new ArrayList<>();
        for (SubnetEntry entry : plan.subnets) {
            for (int host = startHost; host <= endHost; host++) {
                String ip = entry.prefix + host;
                if (plan.ownIps.contains(ip)) continue;
                candidates.add("http://" + ip + ":" + DEFAULT_PORT);
            }
        }
        return probeUrlsParallel(gen, candidates, connectTimeoutMs, readTimeoutMs);
    }

    private String probeUrlsParallel(
            int gen,
            List<String> candidates,
            int connectTimeoutMs,
            int readTimeoutMs
    ) {
        if (candidates.isEmpty()) return null;

        ExecutorService pool = Executors.newFixedThreadPool(
                Math.min(SCAN_THREADS, candidates.size())
        );
        CompletionService<String> ecs = new ExecutorCompletionService<>(pool);
        int submitted = 0;
        try {
            for (final String url : candidates) {
                if (isStale(gen)) break;
                ecs.submit(() -> {
                    if (isStale(gen)) return null;
                    return probeHealthz(url, connectTimeoutMs, readTimeoutMs) ? url : null;
                });
                submitted++;
            }

            for (int i = 0; i < submitted; i++) {
                if (isStale(gen)) return null;
                Future<String> future = ecs.take();
                String result = future.get();
                if (result != null) {
                    return result;
                }
            }
        } catch (Exception ignored) {
        } finally {
            pool.shutdownNow();
        }
        return null;
    }

    private boolean probeHealthz(String baseUrl, int timeoutMs) {
        return probeHealthz(baseUrl, timeoutMs, timeoutMs);
    }

    private boolean probeHealthz(String baseUrl, int connectTimeoutMs, int readTimeoutMs) {
        HttpURLConnection conn = null;
        try {
            String trimmed = baseUrl.endsWith("/")
                    ? baseUrl.substring(0, baseUrl.length() - 1)
                    : baseUrl;
            URL url = new URL(trimmed + "/healthz");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setUseCaches(false);
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setInstanceFollowRedirects(false);

            int code = conn.getResponseCode();
            if (code != 200) return false;

            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            );
            StringBuilder sb = new StringBuilder();
            char[] buf = new char[256];
            int n;
            while ((n = reader.read(buf)) > 0 && sb.length() < 512) {
                sb.append(buf, 0, n);
            }
            reader.close();
            String body = sb.toString();
            return body.contains("\"ok\":true") && body.contains("\"rooms\":");
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private List<String> loadKnownUrls() {
        List<String> list = new ArrayList<>();
        String raw = prefs.getString(KEY_KNOWN_URLS, "");
        if (raw == null || raw.isEmpty()) return list;
        for (String line : raw.split("\\n")) {
            String u = normalizeUrl(line);
            if (!u.isEmpty() && !list.contains(u)) {
                list.add(u);
            }
        }
        return list;
    }

    private void saveUrl(String url) {
        currentUrl = url;
        List<String> known = loadKnownUrls();
        known.remove(url);
        known.add(0, url);
        while (known.size() > MAX_KNOWN_URLS) {
            known.remove(known.size() - 1);
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < known.size(); i++) {
            if (i > 0) sb.append('\n');
            sb.append(known.get(i));
        }

        SharedPreferences.Editor editor = prefs.edit()
                .putString(KEY_SERVER_URL, url)
                .putString(KEY_KNOWN_URLS, sb.toString());
        if (url.startsWith("https://")) {
            editor.putString(KEY_CLOUD_URL, url);
        }
        editor.apply();
    }

    private boolean isStale(int gen) {
        return isFinishing() || isDestroyed() || scanGen.get() != gen;
    }

    private void postStatus(final int gen, final String text) {
        mainHandler.post(() -> {
            if (!isStale(gen)) {
                loadingStatusText.setText(text);
            }
        });
    }

    private void onServerFound(final int gen, final String url, final String toastText) {
        mainHandler.post(() -> {
            if (isStale(gen)) return;
            boolean changed = !url.equals(currentUrl);
            saveUrl(url);
            if (changed || !pageLoadedSuccessfully) {
                Toast.makeText(MainActivity.this, toastText, Toast.LENGTH_SHORT).show();
            }
            loadGameUrl(url, true);
        });
    }

    private void postError(final int gen, final String detail) {
        mainHandler.post(() -> {
            if (!isStale(gen)) {
                showErrorOverlay(detail);
            }
        });
    }

    private Button makeStyledButton(String label, String bgHex, String textHex) {
        Button btn = new Button(this);
        btn.setText(label);
        btn.setAllCaps(false);
        btn.setTextColor(Color.parseColor(textHex));
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        btn.setPadding(dp(14), dp(8), dp(14), dp(8));
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(bgHex));
        bg.setCornerRadius(dp(8));
        bg.setStroke(dp(1), Color.parseColor("#e6c87a"));
        btn.setBackground(bg);
        return btn;
    }

    private LinearLayout.LayoutParams makeBtnLp() {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lp.leftMargin = dp(6);
        lp.rightMargin = dp(6);
        return lp;
    }

    private void showErrorOverlay(String detail) {
        loadingOverlay.setVisibility(View.GONE);
        String prefix = currentUrl.isEmpty() ? "" : ("上次地址：" + currentUrl + "\n");
        errorDetailText.setText(prefix + detail);
        errorOverlay.setVisibility(View.VISIBLE);
    }

    private void loadGameUrl(String url, boolean fromAutoScan) {
        errorOverlay.setVisibility(View.GONE);
        loadingOverlay.setVisibility(View.GONE);
        pageLoadedSuccessfully = false;
        autoScanTriedForCurrentLoad = fromAutoScan;
        currentUrl = url;
        webView.loadUrl(url);
    }

    private String normalizeUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            s = "http://" + s;
        }
        while (s.endsWith("/") && s.length() > "https://".length()) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private void showServerDialog() {
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        int pad = dp(18);
        layout.setPadding(pad, dp(10), pad, dp(4));

        TextView hint = new TextView(this);
        hint.setText("填入云端 HTTPS 地址（如 https://xxx.onrender.com，保存后关电脑也能直连）或局域网 IP:3000：");
        hint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        layout.addView(hint);

        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_TEXT_VARIATION_URI);
        input.setSingleLine(true);
        String prefill = prefs.getString(KEY_CLOUD_URL, currentUrl);
        input.setText(prefill);
        input.setSelection(input.getText().length());
        layout.addView(input);

        new AlertDialog.Builder(this)
                .setTitle("服务器地址（支持云端永久地址）")
                .setView(layout)
                .setPositiveButton("保存并进入", (d, w) -> {
                    String normalized = normalizeUrl(input.getText().toString());
                    if (normalized.isEmpty()) {
                        Toast.makeText(this, "请输入有效地址", Toast.LENGTH_SHORT).show();
                        return;
                    }
                    saveUrl(normalized);
                    loadGameUrl(normalized, false);
                })
                .setNeutralButton("自动扫描", (d, w) -> startAutoDiscover(false))
                .setNegativeButton("取消", (d, w) -> {
                    if (!pageLoadedSuccessfully) {
                        loadingOverlay.setVisibility(View.GONE);
                        errorOverlay.setVisibility(View.VISIBLE);
                    }
                })
                .show();
    }

    private void showMenuDialog() {
        final String[] items = new String[]{
                "重新自动扫描 UU / Wi-Fi",
                "刷新当前页面",
                "设置云端 / 手动服务器地址（当前：" + (currentUrl.isEmpty() ? "未设置" : currentUrl) + "）",
                "退出应用"
        };
        new AlertDialog.Builder(this)
                .setTitle("三国杀启动器菜单")
                .setItems(items, (dialog, which) -> {
                    if (which == 0) {
                        startAutoDiscover(false);
                    } else if (which == 1) {
                        if (!currentUrl.isEmpty()) {
                            loadGameUrl(currentUrl, false);
                        } else {
                            startAutoDiscover(true);
                        }
                    } else if (which == 2) {
                        showServerDialog();
                    } else if (which == 3) {
                        finish();
                    }
                })
                .setNegativeButton("取消", null)
                .show();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            long now = System.currentTimeMillis();
            if (now - lastBackPressMs < 1800L) {
                showMenuDialog();
            } else {
                lastBackPressMs = now;
                Toast.makeText(this, "再按一次返回打开菜单（自动扫描/云端/退出）", Toast.LENGTH_SHORT).show();
            }
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
        applyImmersiveMode();
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (webView != null) webView.onPause();
    }

    @Override
    protected void onDestroy() {
        scanGen.incrementAndGet();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    @SuppressWarnings("deprecation")
    private void applyImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
            );
        }
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        );
    }
}
