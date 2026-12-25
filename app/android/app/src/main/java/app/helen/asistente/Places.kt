package app.helen.asistente

import android.Manifest.permission.ACCESS_BACKGROUND_LOCATION
import android.Manifest.permission.ACCESS_FINE_LOCATION
import android.annotation.SuppressLint
import android.app.PendingIntent
import android.bluetooth.BluetoothDevice
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager.PERMISSION_GRANTED
import android.location.Location
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import org.json.JSONArray
import org.json.JSONObject

private const val PLACE = "app.helen.asistente.PLACE"
private const val MOVED = "app.helen.asistente.MOVED"

/** Says when he gets to his places, when he leaves them and when he moves a good way, with the app closed too. */
object Places {
    private const val LIST = "placesList"
    private const val INSIDE = "placesInside"
    private const val OFTEN = 15 * 60_000L
    private const val FAR = 500f

    /** `part`: only with the app open, and then nobody wakes it up when he arrives. */
    fun allowed(context: Context): String? = when {
        context.checkSelfPermission(ACCESS_FINE_LOCATION) != PERMISSION_GRANTED -> null
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && context.checkSelfPermission(ACCESS_BACKGROUND_LOCATION) != PERMISSION_GRANTED -> "part"
        else -> "yes"
    }

    private fun manager(context: Context) = context.getSystemService(LocationManager::class.java)

    private fun all(context: Context) = JSONArray(context.prefs().getString(LIST, "[]")).let { list -> List(list.length(), list::getJSONObject) }

    /** Android writes in it what has happened, so it has to be able to change it. Only this app gets it. */
    private fun signal(context: Context, action: String, id: String = ""): PendingIntent = PendingIntent.getBroadcast(
        context, 0, Intent(context, Arrivals::class.java).setAction(action).setData(Uri.fromParts("helen", id, null)),
        PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
    )

    /** The one that spends less of those there are: the antennas and the wifi before the satellites. */
    fun provider(context: Context): String {
        val there = manager(context).allProviders
        return listOf("fused", LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER).first { it in there || it == LocationManager.PASSIVE_PROVIDER }
    }

    /** Android forgets it all when the phone restarts and when the app changes: it is said again, and it changes nothing if it was there. */
    @SuppressLint("MissingPermission")
    fun listen(context: Context) {
        if (!context.prefs().getBoolean("places", false) || allowed(context) == null) return
        for (place in all(context)) manager(context).addProximityAlert(place.getDouble("lat"), place.getDouble("lon"), maxOf(100f, place.getDouble("radius").toFloat()), -1, signal(context, PLACE, place.getString("id")))
        manager(context).requestLocationUpdates(provider(context), OFTEN, FAR, signal(context, MOVED))
    }

    fun stop(context: Context) {
        for (place in all(context)) manager(context).removeProximityAlert(signal(context, PLACE, place.getString("id")))
        manager(context).removeUpdates(signal(context, MOVED))
    }

    fun watch(context: Context, places: JSONArray) {
        if (places.toString() == context.prefs().getString(LIST, null)) return
        stop(context)
        context.prefs().edit().putString(LIST, places.toString()).apply()
        listen(context)
    }

    /** Each time it starts listening, Android says again that he is where he already was. */
    fun crossed(context: Context, id: String, inside: Boolean) {
        val before = context.prefs().getStringSet(INSIDE, null).orEmpty()
        val place = all(context).find { it.getString("id") == id } ?: return
        if (inside == id in before) return
        context.prefs().edit().putStringSet(INSIDE, if (inside) before + id else before - id).apply()
        Reports.send(context, "que" to if (inside) "llego" else "salgo", "sitio" to place.getString("name"))
    }

    /** He has turned the car off: where it is, or nothing if the phone does not know. */
    @SuppressLint("MissingPermission")
    fun parked(context: Context, done: () -> Unit) {
        val tell = { here: Location? ->
            here?.let { Reports.send(context, "que" to "coche", "lat" to it.latitude, "lon" to it.longitude, "exactitud" to it.accuracy.toDouble()) }
            done()
        }
        if (allowed(context) == null) done()
        else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) manager(context).getCurrentLocation(provider(context), null, context.mainExecutor, tell)
        else tell(manager(context).run { allProviders.mapNotNull { getLastKnownLocation(it) } }.maxByOrNull { it.time })
    }
}

/** What Android says about his places. Nobody else can call it. */
class Arrivals : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == PLACE && intent.hasExtra(LocationManager.KEY_PROXIMITY_ENTERING)) {
            Places.crossed(context, intent.data?.schemeSpecificPart.orEmpty(), intent.getBooleanExtra(LocationManager.KEY_PROXIMITY_ENTERING, false))
        } else if (intent.action == MOVED) {
            @Suppress("DEPRECATION")
            val here = intent.getParcelableExtra<Location>(LocationManager.KEY_LOCATION_CHANGED) ?: return
            Reports.send(context, "que" to "estoy", "lat" to here.latitude, "lon" to here.longitude, "exactitud" to here.accuracy.toDouble())
        }
    }
}

/** What Android says to everybody: that it has started, that the app is a new one and that a Bluetooth device has gone. */
class Signals : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED || intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) return Places.listen(context)
        @Suppress("DEPRECATION")
        val gone = intent.getParcelableExtra<BluetoothDevice>(BluetoothDevice.EXTRA_DEVICE)?.address ?: return
        val car = context.prefs().getString("carId", null)
        if (intent.action != BluetoothDevice.ACTION_ACL_DISCONNECTED || gone != car || !context.prefs().getBoolean("car", false)) return
        val pending = goAsync()
        Places.parked(context, pending::finish)
    }
}
