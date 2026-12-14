package com.smartpathapps.umrahp2p

/** Bounded input gate only. The shared application verifies the canonical signed claims. */
internal object ConsentMeshToken {
  private const val MAX_LENGTH = 1024
  private const val PREFIX = "CM3."

  fun accepts(token: String): Boolean {
    if (token.length !in (PREFIX.length + 1)..MAX_LENGTH || !token.startsWith(PREFIX)) return false
    for (index in PREFIX.length until token.length) {
      val c = token[index]
      if (c !in 'A'..'Z' && c !in 'a'..'z' && c !in '0'..'9' && c != '-' && c != '_') return false
    }
    return true
  }
}
