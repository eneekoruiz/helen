package app.helen.asistente

import android.content.Context
import android.content.SharedPreferences
import android.os.Bundle
import androidx.activity.addCallback
import androidx.activity.enableEdgeToEdge
import com.getcapacitor.BridgeActivity
import com.getcapacitor.CapConfig
import java.io.File
import org.json.JSONObject

private const val ADDRESS = "address"
private const val CONFIG = "capacitor.config.json"

fun Context.prefs(): SharedPreferences = getSharedPreferences("helen", Context.MODE_PRIVATE)

/** What `capacitor.config.js` says. */
private fun Context.built() = JSONObject(assets.open(CONFIG).bufferedReader().use { it.readText() })

/** Where she lives: what he wrote or, if he has written nothing, the one the app was built for. Empty, he wants to write another. */
var Context.address: Address?
    get() = Address.of(prefs().getString(ADDRESS, null) ?: built().optJSONObject("server")?.optString("url"))
    set(value) = prefs().edit().putString(ADDRESS, value?.origin.orEmpty()).apply()

/** Her page, from where he said, and what a page cannot do by itself. Without an address, the one that asks for it. */
class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(HelenPlugin::class.java)
        // Capacitor only takes an address from a file: the one that comes with the app, and his.
        val json = built()
        json.optJSONObject("server")?.put("url", address?.origin)
        File(filesDir, CONFIG).writeText(json.toString())
        config = CapConfig.loadFromFile(this, filesDir.path)
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        onBackPressedDispatcher.addCallback(this) {
            bridge?.webView?.takeIf { it.canGoBack() }?.goBack() ?: moveTaskToBack(true)
        }
    }
}
