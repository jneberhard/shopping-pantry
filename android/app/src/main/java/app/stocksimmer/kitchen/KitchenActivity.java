package app.stocksimmer.kitchen;

import android.content.Intent;
import android.net.Uri;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class KitchenActivity extends LauncherActivity {
    @Override
    protected Uri getUrlForIntent(Intent intent) {
        Uri url = intent.getData();
        if (url == null || !"https".equalsIgnoreCase(url.getScheme())) {
            return null;
        }

        String host = Uri.parse(getString(R.string.launch_url)).getEncodedAuthority();
        String authority = url.getEncodedAuthority();
        return host.equalsIgnoreCase(authority) || (host + ":443").equalsIgnoreCase(authority)
                ? url
                : null;
    }

    @Override
    protected Uri getLaunchingUrl() {
        Uri url = getUrlForIntent(getIntent());
        return url == null ? Uri.parse(getString(R.string.launch_url)) : url;
    }
}
