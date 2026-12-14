package com.smartpathapps.umrahp2p

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ConsentMeshTokenTest {
  @Test fun codeFromQrOrFileUsesStrictAsciiEnvelope() {
    assertTrue(ConsentMeshToken.accepts("CM3.AZaz09-_"))
  }

  @Test fun requiresExactVersionAndNonemptyPayload() {
    for (value in listOf("", "CM3.", "CM2.abc", "cm3.abc", "https://example.test/CM3.abc")) {
      assertFalse(value, ConsentMeshToken.accepts(value))
    }
  }

  @Test fun refusesWhitespaceUnpairedSurrogatesAndNonAscii() {
    for (value in listOf(" CM3.abc", "CM3.abc\n", "CM3.ab=c", "CM3.ab/c", "CM3.ab+c", "CM3.á", "CM3.\uD800")) {
      assertFalse(value, ConsentMeshToken.accepts(value))
    }
  }

  @Test fun boundsInputBeforeScanning() {
    assertTrue(ConsentMeshToken.accepts("CM3." + "A".repeat(1020)))
    assertFalse(ConsentMeshToken.accepts("CM3." + "A".repeat(1021)))
    assertFalse(ConsentMeshToken.accepts("CM3." + "A".repeat(64 * 1024)))
  }
}
