package in.pharmaconnect.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.android.installreferrer.api.InstallReferrerClient;
import com.android.installreferrer.api.InstallReferrerStateListener;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

/** The few things the app needs that no Capacitor plugin covers. */
@CapacitorPlugin(name = "Pharma")
public class PharmaPlugin extends Plugin {

    private static final String REFERRER_READ = "referrer_read";

    /** Kept until the next print, because Android reads the pages from it while the print screen is open. */
    private WebView printView;

    @PluginMethod
    public void info(PluginCall call) {
        Context context = getContext();
        String version = "";
        try {
            version = context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        } catch (Exception ignored) {
            // Shown in Linked devices only.
        }
        JSObject result = new JSObject();
        result.put("device", Build.MANUFACTURER + " " + Build.MODEL);
        result.put("version", version);
        // google-services.json adds this value at build time. Without it, asking Firebase for a token fails.
        result.put("pushReady", context.getResources().getIdentifier("google_app_id", "string", context.getPackageName()) != 0);
        call.resolve(result);
    }

    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html", "");
        String title = call.getString("title", "PharmaConnect");
        getActivity().runOnUiThread(() -> {
            WebView view = new WebView(getActivity()); // JavaScript is off by default and stays off
            view.setWebViewClient(
                new WebViewClient() {
                    private boolean started;

                    @Override
                    public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                        return true;
                    }

                    @Override
                    public void onPageFinished(WebView v, String url) {
                        if (started) return;
                        started = true;
                        try {
                            PrintManager printer = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                            PrintAttributes a4 = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                            printer.print(title, v.createPrintDocumentAdapter(title), a4);
                            call.resolve();
                        } catch (Exception e) {
                            call.reject("Printing isn't available on this phone.", e);
                        }
                    }
                }
            );
            printView = view;
            view.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
        });
    }

    /** Which bill QR led to this install. The Play Store keeps it for 90 days, so it is read only once. */
    @PluginMethod
    public void installReferrer(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences("pharma", Context.MODE_PRIVATE);
        if (prefs.getBoolean(REFERRER_READ, false)) {
            answer(call, "");
            return;
        }
        InstallReferrerClient client = InstallReferrerClient.newBuilder(getContext()).build();
        AtomicBoolean done = new AtomicBoolean();
        // The app waits for this answer before it opens, so never wait long for the Play Store.
        getBridge().getWebView().postDelayed(() -> { if (done.compareAndSet(false, true)) answer(call, ""); }, 2000);
        try {
            client.startConnection(
                new InstallReferrerStateListener() {
                    @Override
                    public void onInstallReferrerSetupFinished(int code) {
                        String referrer = "";
                        try {
                            if (code == InstallReferrerClient.InstallReferrerResponse.OK) referrer = client.getInstallReferrer().getInstallReferrer();
                        } catch (Exception ignored) {
                            // Treated as an install without a QR.
                        }
                        if (done.compareAndSet(false, true)) {
                            if (code != InstallReferrerClient.InstallReferrerResponse.SERVICE_UNAVAILABLE) prefs.edit().putBoolean(REFERRER_READ, true).apply();
                            answer(call, referrer == null ? "" : referrer);
                        }
                        client.endConnection();
                    }

                    @Override
                    public void onInstallReferrerServiceDisconnected() {
                        if (done.compareAndSet(false, true)) answer(call, "");
                    }
                }
            );
        } catch (Exception e) {
            if (done.compareAndSet(false, true)) answer(call, "");
        }
    }

    private static void answer(PluginCall call, String referrer) {
        JSObject result = new JSObject();
        result.put("referrer", referrer);
        call.resolve(result);
    }
}
