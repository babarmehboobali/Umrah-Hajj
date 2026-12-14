package com.smartpath.astrashare

/** Portable Wi-Fi QR payload; browsers do not automatically open from a Wi-Fi QR join. */
object WifiInvitation {
    private fun escape(text: String): String = buildString {
        for (c in text) {
            if (c in listOf('\\', ';', ',', ':', '"')) append('\\')
            append(c)
        }
    }

    fun wifiQr(ssid: String, password: String, auth: String = "WPA"): String {
        require(ssid.isNotBlank() && ssid.length <= 128) { "SSID missing/too long" }
        require(auth in setOf("WPA", "SAE")) { "Unsupported hotspot security for Wi-Fi QR" }
        require(password.length in 8..63) { "WPA password missing/invalid" }
        return "WIFI:T:$auth;S:${escape(ssid)};P:${escape(password)};H:false;;"
    }

    fun portalQr(url: String): String {
        require(Regex("http://(?:\\d{1,3}\\.){3}\\d{1,3}:\\d{1,5}/s/[A-Za-z0-9_-]{43}/").matches(url)) {
            "Only a local numeric IPv4 sharing URL may be displayed"
        }
        return url
    }
}
