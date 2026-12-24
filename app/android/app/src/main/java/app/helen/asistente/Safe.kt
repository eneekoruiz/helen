package app.helen.asistente

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val SLOT = "key"
private const val IV = 12

/** His key for her server. In the phone it is closed with another one that never leaves its chip. */
var Context.key: String?
    get() = prefs().getString(SLOT, null)?.let { runCatching { open(it) }.getOrNull() }
    set(value) = prefs().edit().putString(SLOT, value?.let(::close)).apply()

private fun secret(): SecretKey {
    val chip = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    return chip.getKey(SLOT, null) as SecretKey? ?: KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
        init(
            KeyGenParameterSpec.Builder(SLOT, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .build()
        )
        generateKey()
    }
}

private fun close(text: String): String {
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, secret()) }
    return Base64.getEncoder().encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()))
}

private fun open(text: String): String {
    val data = Base64.getDecoder().decode(text)
    val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, data, 0, IV)) }
    return String(cipher.doFinal(data, IV, data.size - IV))
}
