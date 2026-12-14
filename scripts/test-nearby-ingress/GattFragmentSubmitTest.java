package com.smartpathapps.umrahp2p;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Host regression for the two platform submission callbacks. Run with -ea. */
public final class GattFragmentSubmitTest {
  public static void main(String[] args) {
    List<Integer> attempts = new ArrayList<>();
    for (int frame : new int[]{0, 1, 2}) {
      boolean ok = GattFragmentSubmit.withRetry(() -> {
        attempts.add(frame);
        return frame != 1 || attempts.size() == 3;
      }, () -> {});
      if (!ok) break;
    }
    assert attempts.equals(Arrays.asList(0, 1, 1, 2));
    attempts.clear();
    for (int frame : new int[]{0, 1, 2}) {
      if (!GattFragmentSubmit.withRetry(() -> { attempts.add(frame); return frame == 0; }, () -> {})) break;
    }
    assert attempts.equals(Arrays.asList(0, 1, 1, 1));
    assert !GattFragmentSubmit.withRetry(() -> false, () -> { throw new InterruptedException(); });
    assert Thread.interrupted();
    System.out.println("GATT fragment submission checks passed");
  }
}
