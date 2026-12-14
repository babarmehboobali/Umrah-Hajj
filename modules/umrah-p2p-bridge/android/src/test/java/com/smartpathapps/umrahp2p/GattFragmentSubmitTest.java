package com.smartpathapps.umrahp2p;

import org.junit.Test;
import static org.junit.Assert.*;

public final class GattFragmentSubmitTest {
  @Test public void timeoutCannotAuthorizeAnotherWriteOnTheSameLink() throws Exception {
    GattFragmentSubmit.WriteGate gate = new GattFragmentSubmit.WriteGate();
    assertTrue(gate.acquire(0));
    assertFalse(gate.acquire(0));
    assertTrue(gate.isExpired());
    gate.release(); // Late Android completion arrives after retirement.
    assertFalse(gate.acquire(0));
  }

  @Test public void nextLinkAndOrdinaryWriteCompletionKeepProgress() throws Exception {
    GattFragmentSubmit.WriteGate stalled = new GattFragmentSubmit.WriteGate();
    assertTrue(stalled.acquire(0));
    assertFalse(stalled.acquire(0));
    GattFragmentSubmit.WriteGate healthy = new GattFragmentSubmit.WriteGate();
    assertTrue(healthy.acquire(0));
    healthy.release();
    assertFalse(healthy.isExpired());
    assertTrue(healthy.acquire(0));
  }
}
