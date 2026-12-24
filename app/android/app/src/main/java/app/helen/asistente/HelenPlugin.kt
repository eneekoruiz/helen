package app.helen.asistente

import android.net.Uri
import android.os.Build
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** What her page asks the phone for. `app/www/helen-app.js` gives it its shape, and `web/src/types/helenapp.d.ts` its types. */
@CapacitorPlugin(name = "Helen")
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

    /** Nothing of his is left in the app, and it asks for an address again. */
    @PluginMethod
    fun forget(call: PluginCall) = answer(call) {
        empty()
        context.address = null
        call.resolve()
        activity.recreate()
    }

    private fun empty() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) faces?.forget()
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
}
