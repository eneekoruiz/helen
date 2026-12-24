package app.helen.asistente

import java.net.URI

/** Where his Helen lives. Only the origin, and only over https: his key and his places go there. */
class Address private constructor(val host: String, /** As a browser writes it, which is what the server compares. */ val origin: String) {
    companion object {
        fun of(text: String?): Address? {
            val clean = text?.trim().orEmpty()
            val uri = runCatching { URI(if ("://" in clean) clean else "https://$clean") }.getOrNull() ?: return null
            val host = uri.host?.lowercase()
            if (host == null || '.' !in host || uri.userInfo != null || !uri.scheme.equals("https", ignoreCase = true)) return null
            return Address(host, "https://$host" + if (uri.port == -1 || uri.port == 443) "" else ":${uri.port}")
        }
    }
}
