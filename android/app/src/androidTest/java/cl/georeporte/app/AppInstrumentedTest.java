package cl.georeporte.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Se ejecuta en un emulador o dispositivo: comprueba el paquete, los permisos declarados y el arranque. */
@RunWith(AndroidJUnit4.class)
public class AppInstrumentedTest {

    private final Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();

    @Test
    public void usesGeoReportePackage() {
        assertEquals("cl.georeporte.app", context.getPackageName());
    }

    @Test
    public void declaresPeripheralPermissions() throws Exception {
        String[] requested = context
            .getPackageManager()
            .getPackageInfo(context.getPackageName(), PackageManager.GET_PERMISSIONS)
            .requestedPermissions;
        List<String> declared = Arrays.asList(requested);
        assertTrue(declared.contains(Manifest.permission.CAMERA));
        assertTrue(declared.contains(Manifest.permission.ACCESS_FINE_LOCATION));
        assertTrue(declared.contains(Manifest.permission.ACCESS_COARSE_LOCATION));
    }

    @Test
    public void startsWithWebView() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> assertTrue(activity.getBridge().getWebView().isShown()));
        }
    }
}
