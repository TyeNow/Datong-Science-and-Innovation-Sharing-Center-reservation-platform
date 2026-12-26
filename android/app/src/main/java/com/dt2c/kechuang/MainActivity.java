package com.dt2c.kechuang;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.CookieManager;
import android.net.http.SslError;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;

/**
 * 大同科创共享中心 · Android 壳应用
 *
 * 刻意用 WebView 壳而不是原生重写：
 * 系统的核心资产是 Web 端（预约、审核、成长工作台），壳只负责
 * "装得上、打得开、体验像原生"，功能与网站永远同源，不会出现两套逻辑。
 *
 * 关键处理：
 * - Cookie / DOM Storage 持久化：登录态在 App 重启后仍然有效；
 * - 文件选择：走 onShowFileChooser，让上传附件、传照片可用；
 * - 返回键：优先让 WebView 回退历史，而不是直接退出；
 * - 外链：非本站链接交给系统浏览器，避免在壳里迷路；
 * - 混合内容与不安全证书：默认拒绝，不给中间人留口子。
 */
public class MainActivity extends AppCompatActivity {

    private WebView webView;
    private String siteUrl;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), true);

        siteUrl = BuildConfig.SITE_URL;

        webView = new WebView(this);
        setContentView(webView);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }

        // 登录态持久化：默认 CookieManager 在应用内已是持久化的，
        // 这里显式接受第三方 Cookie 也没必要（本站不需要），但要允许同站 Cookie。
        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String host = uri.getHost();
                if (host != null && (host.equals("dt.ty2c.com") || host.endsWith(".ty2c.com"))) {
                    return false; // 本站，留在 App 内
                }
                // 外部链接交给系统浏览器
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, uri));
                } catch (Exception ignored) {
                    // 没有可用的浏览器时静默忽略，不打断用户
                }
                return true;
            }

            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                // 证书错误一律拒绝，绝不 proceed（这是最常见的中间人口子）
                handler.cancel();
                Toast.makeText(MainActivity.this, "证书校验失败，已拒绝连接", Toast.LENGTH_LONG).show();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request,
                                        android.webkit.WebResourceError error) {
                // 主文档加载失败时给一个可重试的原生兜底页，而不是白屏 / 系统错误页。
                // 只处理主框架，子资源失败不打断页面。
                if (request.isForMainFrame()) {
                    showOfflinePage();
                }
            }
        });

        // 文件下载：交给系统浏览器处理（带登录态的导出链接建议仍在网页内完成）
        webView.setDownloadListener((url, userAgent, contentDisposition, mimeType, contentLength) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
            } catch (Exception ignored) {
                Toast.makeText(MainActivity.this, "无法打开下载链接", Toast.LENGTH_SHORT).show();
            }
        });

        // 文件选择：上传附件 / 拍照走系统选择器
        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView view,
                                             android.webkit.ValueCallback<Uri[]> filePathCallback,
                                             FileChooserParams fileChooserParams) {
                filePathCallbackRef = filePathCallback;
                try {
                    Intent intent = fileChooserParams.createIntent();
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    startActivityForResult(
                            Intent.createChooser(intent, "选择文件"),
                            REQUEST_FILE);
                    return true;
                } catch (Exception e) {
                    filePathCallbackRef = null;
                    filePathCallback.onReceiveValue(null);
                    return false;
                }
            }
        });

        if (savedInstanceState != null) {
            webView.restoreState(savedInstanceState);
        } else {
            webView.loadUrl(siteUrl);
        }

        // 返回键：先回退网页历史，无历史时才退出
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    /** 断网 / 主文档加载失败时的原生兜底页，带「重试」按钮，不依赖网络资源。 */
    private void showOfflinePage() {
        String html = "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">"
                + "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;"
                + "justify-content:center;background:#f5f7fa;color:#17324d;"
                + "font-family:-apple-system,system-ui,sans-serif}"
                + ".box{text-align:center;padding:32px;max-width:320px}"
                + "h1{font-size:19px;margin:0 0 12px}p{color:#5b7189;font-size:14px;"
                + "line-height:1.8;margin:0 0 24px}button{border:0;border-radius:10px;"
                + "background:#01507C;color:#fff;font-size:15px;padding:12px 32px}</style>"
                + "</head><body><div class=\"box\"><h1>暂时无法连接</h1>"
                + "<p>请检查网络后重试。<br>成都市第二十中学校 · 大同科创共享中心</p>"
                + "<button onclick=\"location.href='" + siteUrl + "'\">重新加载</button>"
                + "</div></body></html>";
        webView.loadDataWithBaseURL(siteUrl, html, "text/html", "utf-8", null);
    }

    private static final int REQUEST_FILE = 1001;

    /** onShowFileChooser 交来的回调，等 onActivityResult 时兑现。 */
    private android.webkit.ValueCallback<Uri[]> filePathCallbackRef;

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_FILE) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                if (data.getClipData() != null) {
                    int count = data.getClipData().getItemCount();
                    results = new Uri[count];
                    for (int i = 0; i < count; i++) {
                        results[i] = data.getClipData().getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            if (filePathCallbackRef != null) {
                filePathCallbackRef.onReceiveValue(results);
                filePathCallbackRef = null;
            }
        }
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        webView.saveState(outState);
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && webView.canGoBack()) {
            webView.goBack();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.loadUrl("about:blank");
            webView.destroy();
        }
        super.onDestroy();
    }
}
