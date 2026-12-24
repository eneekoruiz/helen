package app.helen.asistente

import android.app.Activity
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricManager.Authenticators.BIOMETRIC_STRONG
import android.hardware.biometrics.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import androidx.annotation.RequiresApi
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.spec.ECGenParameterSpec

/** Why something could not be. The page says it in her words. */
class Refusal(val code: String) : Exception(code)

/** The key that opens her. It is made in the chip of the phone and never leaves it, and each signature needs his face, his fingerprint or the code of the phone. */
@RequiresApi(Build.VERSION_CODES.R)
class Faces(private val activity: Activity) {
    private val prefs = activity.prefs()
    private val chip = KeyStore.getInstance(CHIP).apply { load(null) }

    val can: Boolean get() = activity.getSystemService(BiometricManager::class.java).canAuthenticate(HIM) == BiometricManager.BIOMETRIC_SUCCESS

    /** The key signs once before it counts: that is how the phone recognises him, and how it is known to work. */
    fun add(challenge: String, known: List<String>, to: Address, done: (Result<Map<String, String>>) -> Unit) {
        if (prefs.getString(SLOT, null) in known) throw Refusal("there")
        forget()
        val pair = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, CHIP).run {
            initialize(
                KeyGenParameterSpec.Builder(SLOT, KeyProperties.PURPOSE_SIGN)
                    .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                    .setDigests(KeyProperties.DIGEST_SHA256)
                    .setUserAuthenticationRequired(true)
                    .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
                    .build()
            )
            generateKeyPair()
        }
        val id = ByteArray(16).also(SecureRandom()::nextBytes)
        val name = Passkey.base64url(id)
        val client = Passkey.client("webauthn.create", challenge, to.origin)
        val auth = Passkey.auth(to.host, id)
        sign(pair.private, Passkey.signed(auth, client), "Para que Helen se abra con tu cara") { signed ->
            done(signed.map {
                prefs.edit().putString(SLOT, name).apply()
                mapOf("id" to name, "key" to Passkey.base64url(pair.public.encoded), "client" to Passkey.base64url(client), "auth" to Passkey.base64url(auth))
            })
        }
    }

    fun show(challenge: String, known: List<String>, to: Address, done: (Result<Map<String, String>>) -> Unit) {
        val name = prefs.getString(SLOT, null)
        val key = chip.getKey(SLOT, null) as PrivateKey?
        if (name == null || key == null || name !in known) throw Refusal("missing")
        val client = Passkey.client("webauthn.get", challenge, to.origin)
        val auth = Passkey.auth(to.host)
        sign(key, Passkey.signed(auth, client), "Para abrir a Helen") { signed ->
            done(signed.map { mapOf("id" to name, "client" to Passkey.base64url(client), "auth" to Passkey.base64url(auth), "signature" to Passkey.base64url(it)) })
        }
    }

    fun forget() {
        chip.deleteEntry(SLOT)
        prefs.edit().remove(SLOT).apply()
    }

    private fun sign(key: PrivateKey, data: ByteArray, why: String, done: (Result<ByteArray>) -> Unit) {
        val signature = Signature.getInstance("SHA256withECDSA").apply { initSign(key) }
        BiometricPrompt.Builder(activity).setTitle("Helen").setSubtitle(why).setAllowedAuthenticators(HIM).build().authenticate(
            BiometricPrompt.CryptoObject(signature),
            CancellationSignal(),
            activity.mainExecutor,
            object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(runCatching { signature.run { update(data); sign() } })
                override fun onAuthenticationError(code: Int, text: CharSequence?) = done(Result.failure(Refusal("cancelled")))
            }
        )
    }

    private companion object {
        const val CHIP = "AndroidKeyStore"
        const val SLOT = "face"
        const val HIM = BIOMETRIC_STRONG or DEVICE_CREDENTIAL
    }
}
