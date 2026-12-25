package app.helen.asistente

import java.security.MessageDigest
import java.util.Base64

/**
 * What a browser says when it recognises him (WebAuthn), said by the app: inside its web view passkeys need the server
 * to vouch for the app. The other end is `web/src/server/faces.ts`, and `app/tests/passkey.json` keeps the three together.
 */
object Passkey {
    /** Somebody was there and the phone knew them. [MADE]: it comes with a key made just now. */
    private const val KNOWN: Byte = 0x05
    private const val MADE: Byte = 0x45
    private val CHALLENGE = Regex("[A-Za-z0-9_-]{16,200}")

    private fun sha256(data: ByteArray): ByteArray = MessageDigest.getInstance("SHA-256").digest(data)

    fun client(type: String, challenge: String, origin: String): ByteArray =
        """{"type":"$type","challenge":"$challenge","origin":"$origin","crossOrigin":false}""".toByteArray()

    /** [id]: the name of a new key. The counter and the maker stay at zero. */
    fun auth(host: String, id: ByteArray? = null): ByteArray {
        val start = sha256(host.toByteArray()) + (if (id == null) KNOWN else MADE) + ByteArray(4)
        return if (id == null) start else start + ByteArray(16) + byteArrayOf((id.size shr 8).toByte(), id.size.toByte()) + id
    }

    fun signed(auth: ByteArray, client: ByteArray): ByteArray = auth + sha256(client)

    /** What the server asked is letters of base64url: nothing else gets into the text that is signed. */
    fun isChallenge(text: String?): Boolean = text != null && CHALLENGE.matches(text)

    fun base64url(data: ByteArray): String = Base64.getUrlEncoder().withoutPadding().encodeToString(data)
}
