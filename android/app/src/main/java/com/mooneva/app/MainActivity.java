package com.mooneva.app;

import com.getcapacitor.BridgeActivity;
import com.mooneva.app.widget.WidgetSyncPlugin;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(AppIconPlugin.class);
        registerPlugin(ExactAlarmPlugin.class);
        registerPlugin(WidgetSyncPlugin.class);
        registerPlugin(BackupFolderPlugin.class);
        super.onCreate(savedInstanceState);
        removeDoubleKeyboardPadding();
    }

    /**
     * Android 10 and older already shrink the window for the keyboard, but Capacitor's SystemBars
     * pads the WebView's parent by the keyboard height again, so the page is squeezed to a strip
     * and the text field is off screen. The WebView sits below that parent, so it sees the insets
     * last: put the parent's padding back to zero there. Newer Android does not need this.
     */
    private void removeDoubleKeyboardPadding() {
        if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.R) return;
        final android.webkit.WebView webView = getBridge().getWebView();
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(webView, (v, insets) -> {
            ((android.view.View) v.getParent()).setPadding(0, 0, 0, 0);
            return androidx.core.view.ViewCompat.onApplyWindowInsets(v, insets);
        });
    }
}
