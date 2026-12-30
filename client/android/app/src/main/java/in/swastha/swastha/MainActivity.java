package in.swastha.swastha;

import android.content.Intent;
import android.net.Uri;
import io.flutter.embedding.android.FlutterActivity;
import io.flutter.embedding.engine.FlutterEngine;
import io.flutter.plugin.common.MethodChannel;

public class MainActivity extends FlutterActivity {
    @Override public void configureFlutterEngine(FlutterEngine engine) {
        super.configureFlutterEngine(engine);
        new MethodChannel(engine.getDartExecutor().getBinaryMessenger(), "swastha/external")
            .setMethodCallHandler((call, result) -> {
                if (!"open".equals(call.method) || !(call.arguments instanceof String)) {
                    result.notImplemented();
                    return;
                }
                Uri uri = Uri.parse((String) call.arguments);
                boolean emergency = "tel:112".equals(uri.toString());
                if (!emergency && !"https".equals(uri.getScheme())) {
                    result.success(false);
                    return;
                }
                try {
                    startActivity(new Intent(emergency ? Intent.ACTION_DIAL : Intent.ACTION_VIEW, uri));
                    result.success(true);
                } catch (android.content.ActivityNotFoundException e) {
                    result.success(false);
                }
            });
    }
}
