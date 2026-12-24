package app.helen.asistente

import java.io.File
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private fun bytes(text: String) = Base64.getUrlDecoder().decode(text)

class PasskeyTest {
    /** The same file that the tests of the web and of the iPhone read. */
    private val vector = JSONObject(File("../../tests/passkey.json").readText())
    private val add = vector.getJSONObject("add")
    private val show = vector.getJSONObject("show")
    private val host = vector.getString("host")
    private val origin = vector.getString("origin")

    @Test
    fun writesWhatTheServerChecks() {
        assertEquals(add.getString("client"), Passkey.base64url(Passkey.client("webauthn.create", add.getString("challenge"), origin)))
        assertEquals(add.getString("auth"), Passkey.base64url(Passkey.auth(host, bytes(add.getString("id")))))
        val client = Passkey.client("webauthn.get", show.getString("challenge"), origin)
        val auth = Passkey.auth(host)
        assertEquals(show.getString("client"), Passkey.base64url(client))
        assertEquals(show.getString("auth"), Passkey.base64url(auth))
        assertEquals(show.getString("signed"), Passkey.base64url(Passkey.signed(auth, client)))
    }

    @Test
    fun theKeyAndTheSignatureTravelInTheSameShape() {
        val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(bytes(add.getString("key"))))
        assertEquals(add.getString("key"), Passkey.base64url(key.encoded))
        val signature = Signature.getInstance("SHA256withECDSA").apply { initVerify(key); update(bytes(show.getString("signed"))) }
        assertTrue(signature.verify(bytes(show.getString("signature"))))
    }

    @Test
    fun onlyAChallengeGetsIntoWhatIsSigned() {
        assertTrue(Passkey.isChallenge("aZ0_-".repeat(8)))
        for (text in listOf(null, "", "short", "a".repeat(40) + "\"", "a".repeat(40) + "\n")) assertFalse(Passkey.isChallenge(text))
    }
}

class AddressTest {
    @Test
    fun keepsOnlyTheOrigin() {
        for (text in listOf("helen.example", " https://Helen.example/ ", "https://helen.example/settings?a=1#b", "https://helen.example:443")) assertEquals(text, "https://helen.example", Address.of(text)?.origin)
        assertEquals("https://helen.example:8443", Address.of("helen.example:8443")?.origin)
        assertEquals("helen.example", Address.of("helen.example:8443")?.host)
    }

    @Test
    fun refusesWhatIsNotSafe() {
        for (text in listOf(null, "", "helen", "http://helen.example", "https://user:pass@helen.example", "file:///etc/hosts", "javascript://helen.example")) assertNull(text, Address.of(text))
    }
}
