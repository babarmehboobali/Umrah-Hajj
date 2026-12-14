package com.smartpathapps.umrahp2p;

import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

final class NearbyFileBounds {
  static final int MAX_BYTES = 256 * 1024 + 4 * 1024;
  static final int MAX_BASE64 = 4 * ((MAX_BYTES + 2) / 3);

  static boolean validLength(int length) {
    return length > 0 && length <= MAX_BYTES;
  }

  /** A Nearby long ID must never pass through a JavaScript number. */
  static Long parseId(String text) {
    if (text == null || text.length() > 20) return null;
    try {
      long id = Long.parseLong(text);
      return Long.toString(id).equals(text) ? id : null;
    } catch (NumberFormatException invalid) {
      return null;
    }
  }

  /** Reads exactly the authorized size and never writes a byte past it. */
  static void copyExact(InputStream in, OutputStream out, int length) throws IOException {
    if (!validLength(length)) throw new IOException("Invalid Nearby FILE length");
    byte[] buffer = new byte[Math.min(length, 16 * 1024)];
    int remaining = length;
    while (remaining != 0) {
      int count = in.read(buffer, 0, Math.min(buffer.length, remaining));
      if (count <= 0) throw new EOFException("Truncated Nearby FILE");
      out.write(buffer, 0, count);
      remaining -= count;
    }
    if (in.read() != -1) throw new IOException("Oversized Nearby FILE");
  }

  private NearbyFileBounds() {}
}
