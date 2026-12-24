package app.helen.asistente

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothManager
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback

/** What her page asks the phone for. `app/www/helen-app.js` gives it its shape, and `web/src/types/helenapp.d.ts` its types. */
@CapacitorPlugin(
    name = "Helen",
    permissions = [
        Permission(alias = "places", strings = [Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION]),
        Permission(alias = "always", strings = [Manifest.permission.ACCESS_BACKGROUND_LOCATION]),
        Permission(alias = "steps", strings = [Steps.PERMISSION]),
        Permission(alias = "car", strings = [Manifest.permission.BLUETOOTH_CONNECT])
    ]
)
class HelenPlugin : Plugin() {
    private val faces by lazy { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Faces(activity) else null }

    override fun load() = bridge.injectScriptBeforeLoad("helen-app.js")

    /** On the main thread, and with the reason when it cannot be. */
    private fun answer(call: PluginCall, work: () -> Unit) = activity.runOnUiThread {
        runCatching(work).onFailure { call.refuse(it) }
    }

    private fun PluginCall.refuse(error: Throwable) {
        val code = (error as? Refusal)?.code ?: "failed"
        reject(code, code)
    }

    // ---------------------------------------------------------------- where she lives

    @PluginMethod
    fun address(call: PluginCall) = call.resolve(JSObject().put("address", context.address?.origin.orEmpty()))

    /** Only the page that comes in the app may say it, never one from outside. */
    @PluginMethod
    fun setAddress(call: PluginCall) = answer(call) {
        val address = Address.of(call.getString("address"))
        if (address == null || Uri.parse(bridge.webView.url).host != bridge.host) throw Refusal("failed")
        if (address.origin != context.address?.origin) empty()
        context.address = address
        call.resolve()
        activity.recreate()
    }

    /** Nothing of his is left in the app. With `address`, it asks for one again. */
    @PluginMethod
    fun forget(call: PluginCall) = answer(call) {
        val address = context.address
        val another = call.getBoolean("address", false) == true
        empty()
        context.address = if (another) null else address
        call.resolve()
        if (another) activity.recreate()
    }

    private fun empty() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) faces?.forget()
        Places.stop(context)
        Reports.forget(context)
        context.prefs().edit().clear().apply()
    }

    // ---------------------------------------------------------------- his face

    @PluginMethod
    fun canFace(call: PluginCall) = call.resolve(JSObject().put("can", Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && faces?.can == true))

    @PluginMethod
    fun addFace(call: PluginCall) = sign(call, new = true)

    @PluginMethod
    fun showFace(call: PluginCall) = sign(call, new = false)

    private fun sign(call: PluginCall, new: Boolean) = answer(call) {
        val address = context.address
        val challenge = call.getString("challenge")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R || address == null || challenge == null || !Passkey.isChallenge(challenge)) throw Refusal("failed")
        val known = call.getArray("ids")?.toList<String>().orEmpty()
        val done = { result: Result<Map<String, String>> ->
            result.onSuccess { given -> call.resolve(JSObject().apply { given.forEach { (name, value) -> put(name, value) } }) }.onFailure { call.refuse(it) }
            Unit
        }
        faces?.run { if (new) add(challenge, known, address, done) else show(challenge, known, address, done) }
    }

    // ---------------------------------------------------------------- what it tells her by itself

    private fun allowed(alias: String) = when (getPermissionState(alias)) {
        PermissionState.GRANTED -> "yes"
        PermissionState.DENIED -> "no"
        else -> "ask"
    }

    /** Only what this phone can do. */
    private fun state(): JSObject {
        val prefs = context.prefs()
        val all = JSObject().put("key", context.key?.drop(4)?.take(12).orEmpty()).put("waiting", Reports.waiting(context))
        fun add(what: String, allowed: String) = all.put(what, JSObject().put("on", prefs.getBoolean(what, false)).put("allowed", allowed))
        add("places", Places.allowed(context) ?: allowed("places"))
        if (Steps.can(context)) add("steps", allowed("steps"))
        if (bluetooth != null) add("car", if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) "yes" else allowed("car"))
        all.optJSONObject("car")?.put("id", prefs.getString("carId", null))
        return all
    }

    @PluginMethod
    fun status(call: PluginCall) = call.resolve(state())

    /** What it needs is asked for at that moment, and what he says is seen in what it answers. */
    @PluginMethod
    fun turn(call: PluginCall) = answer(call) {
        val what = call.getString("what")
        val on = call.getBoolean("on", false) == true
        if (what !in listOf("places", "steps", "car")) throw Refusal("failed")
        context.prefs().edit().putBoolean(what, on).apply()
        // Before Android 12, nobody had to ask for the Bluetooth.
        val asks = what != "car" || Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
        if (on && asks && getPermissionState(what) != PermissionState.GRANTED) requestPermissionForAlias(what!!, call, "asked") else asked(call)
    }

    /** Where he parks is a place too. And «always» is asked for apart, once Android has the other one. */
    @PermissionCallback
    fun asked(call: PluginCall) {
        val what = call.getString("what")
        val on = call.getBoolean("on", false) == true
        if (on && what == "car" && getPermissionState("places") != PermissionState.GRANTED) requestPermissionForAlias("places", call, "always")
        else if (on && what != "steps") always(call)
        else settled(call)
    }

    @PermissionCallback
    fun always(call: PluginCall) {
        if (Places.allowed(context) == "part") requestPermissionForAlias("always", call, "settled") else settled(call)
    }

    @PermissionCallback
    fun settled(call: PluginCall) {
        val prefs = context.prefs()
        if (prefs.getBoolean("places", false)) Places.listen(context) else Places.stop(context)
        Steps.tell(context)
        call.resolve(state())
    }

    override fun handleOnResume() = Steps.tell(context)

    /** The key of this phone for her server, made by the page with him inside. */
    @PluginMethod
    fun setKey(call: PluginCall) = answer(call) {
        context.key = call.getString("key")?.takeIf { it.startsWith("hln_") } ?: throw Refusal("failed")
        call.resolve()
    }

    @PluginMethod
    fun watch(call: PluginCall) = answer(call) {
        Places.watch(context, call.getArray("places") ?: throw Refusal("failed"))
        call.resolve()
    }

    private val bluetooth get() = context.getSystemService(BluetoothManager::class.java)?.adapter

    /** The Bluetooth devices he has linked: one of them is his car. */
    @SuppressLint("MissingPermission")
    @PluginMethod
    fun cars(call: PluginCall) = answer(call) {
        val cars = bluetooth?.bondedDevices.orEmpty().map { JSObject().put("id", it.address).put("name", it.name ?: it.address) }
        call.resolve(JSObject().put("cars", JSArray(cars)))
    }

    @PluginMethod
    fun setCar(call: PluginCall) = answer(call) {
        context.prefs().edit().putString("carId", call.getString("id")).apply()
        call.resolve(state())
    }

    @PluginMethod
    fun openSettings(call: PluginCall) = answer(call) {
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
        call.resolve()
    }
}
