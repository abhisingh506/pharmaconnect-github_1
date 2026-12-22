package in.pharmaconnect.app;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(PharmaPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
