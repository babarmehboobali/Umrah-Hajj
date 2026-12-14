package com.smartpathapps.umrahp2p;

/** Retry a synchronously rejected local submission. Android owns completion once accepted. */
final class GattFragmentSubmit {
  /** One Android-owned write at a time. A missing completion retires this link's gate. */
  static final class WriteGate {
    private final java.util.concurrent.Semaphore permit = new java.util.concurrent.Semaphore(1);
    private volatile boolean expired;

    boolean isExpired() { return expired; }

    boolean acquire(long timeoutMs) throws InterruptedException {
      if (expired) return false;
      if (permit.tryAcquire(timeoutMs, java.util.concurrent.TimeUnit.MILLISECONDS)) return !expired;
      expired = true;
      return false;
    }

    void release() { permit.release(); }

    /** The platform link has been closed. Wake the worker without granting a write. */
    void retire() {
      expired = true;
      permit.release();
    }
  }

  interface Submit { boolean trySend(); }
  interface Pause { void waitBeforeRetry() throws InterruptedException; }

  static boolean withRetry(Submit submit, Pause pause) {
    for (int attempt = 0; attempt < 3; attempt++) {
      if (submit.trySend()) return true;
      if (attempt == 2) break;
      try {
        pause.waitBeforeRetry();
      } catch (InterruptedException interrupted) {
        Thread.currentThread().interrupt();
        break;
      }
    }
    return false;
  }
}
