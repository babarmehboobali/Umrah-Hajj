package com.smartpathapps.umrahp2p;

import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** Local callback lifetimes. No value in this table authenticates a remote identity. */
final class NearbyIngressSessions {
  private final Map<String, String> sessions = new HashMap<>();
  private final Map<String, String> active = new HashMap<>();

  private final Map<String, String> bindings = new HashMap<>();

  synchronized String begin(String endpoint) { return begin(endpoint, null); }

  synchronized String begin(String endpoint, byte[] rawAuthenticationToken) {
    forgetBinding(endpoint);
    active.remove(endpoint);
    String token = UUID.randomUUID().toString();
    sessions.put(endpoint, token);
    if (rawAuthenticationToken != null && rawAuthenticationToken.length >= 16) {
      try {
        byte[] hash = java.security.MessageDigest.getInstance("SHA-256").digest(rawAuthenticationToken);
        StringBuilder hex = new StringBuilder(64);
        for (byte b : hash) hex.append(String.format(java.util.Locale.US, "%02x", b));
        bindings.put(token, hex.toString());
      } catch (java.security.NoSuchAlgorithmException unavailable) {
        // Ordinary Nearby still works without a binding.
      }
    }
    return token;
  }

  private void forgetBinding(String endpoint) {
    String token = sessions.get(endpoint);
    if (token != null) bindings.remove(token);
  }

  synchronized String binding(String token) {
    return active.containsValue(token) ? bindings.get(token) : null;
  }

  synchronized String endpointFor(String token, String expectedBinding) {
    if (expectedBinding == null || !expectedBinding.equals(binding(token))) return null;
    for (Map.Entry<String, String> entry : active.entrySet()) {
      if (entry.getValue().equals(token)) return entry.getKey();
    }
    return null;
  }

  synchronized String activeToken(String endpoint) {
    return active.get(endpoint);
  }

  synchronized String connected(String endpoint) {
    String token = sessions.get(endpoint);
    if (token != null) active.put(endpoint, token);
    return token;
  }

  synchronized boolean owns(String endpoint, String token) {
    return token.equals(sessions.get(endpoint));
  }

  synchronized String liveToken(String endpoint, String token) {
    return token.equals(active.get(endpoint)) ? token : null;
  }

  synchronized void abandonPending(String endpoint, String token) {
    if (owns(endpoint, token) && !active.containsKey(endpoint)) end(endpoint);
  }

  synchronized String end(String endpoint) {
    forgetBinding(endpoint);
    sessions.remove(endpoint);
    return active.remove(endpoint);
  }

  synchronized void clear() {
    bindings.clear();
    sessions.clear();
    active.clear();
  }

  /** Single-flight SDK startup. Callbacks from invalidated attempts cannot change the current state. */
  static final class Start {
    private long sequence;
    private long pending;
    private boolean active;
    synchronized boolean active() { return active; }

    synchronized long begin() {
      if (active || pending != 0) return 0;
      return pending = ++sequence;
    }

    synchronized boolean complete(long attempt, boolean succeeded) {
      if (attempt == 0 || attempt != pending) return false;
      pending = 0;
      active = succeeded;
      return true;
    }

    synchronized void reset() {
      pending = 0;
      active = false;
    }
  }

  /** Serializes outgoing SDK requests until local acceptance is submitted or a handshake terminates.
   * Incoming SDK callbacks may overlap each other. Their generations independently hold the same gate.
   * The FIFO contains only discovered SDK endpoint handles, never peer names or identity claims. */
  static final class RequestQueue {
    static final int MAX_WAITING = 32;
    private final java.util.LinkedHashSet<String> waiting = new java.util.LinkedHashSet<>();
    private final Map<String, Long> negotiating = new HashMap<>();

    synchronized boolean offer(String endpoint) {
      if (waiting.contains(endpoint) || negotiating.containsKey(endpoint)) return true;
      return waiting.size() < MAX_WAITING && waiting.add(endpoint);
    }

    synchronized String take(long generation) {
      if (!negotiating.isEmpty() || waiting.isEmpty()) return null;
      String endpoint = waiting.iterator().next();
      waiting.remove(endpoint);
      negotiating.put(endpoint, generation);
      return endpoint;
    }

    synchronized void initiated(String endpoint, long generation) {
      waiting.remove(endpoint);
      negotiating.put(endpoint, generation);
    }

    synchronized boolean release(String endpoint, long generation) {
      return negotiating.remove(endpoint, generation) && negotiating.isEmpty() && !waiting.isEmpty();
    }

    synchronized void lost(String endpoint) { waiting.remove(endpoint); }
    synchronized void clear() { waiting.clear(); negotiating.clear(); }
  }

  /** One advertising listener owns the callbacks for its accepted endpoint IDs. */
  static final class Incoming {
    private final Map<String, Long> owners = new HashMap<>();
    private final Map<String, Long> expired = new HashMap<>();

    synchronized boolean begin(String endpoint, long advertiser, boolean permitted) {
      if (!permitted || owners.containsKey(endpoint) || expired.containsKey(endpoint)) return false;
      owners.put(endpoint, advertiser);
      return true;
    }

    synchronized boolean owns(String endpoint, long advertiser) {
      return Long.valueOf(advertiser).equals(owners.get(endpoint));
    }

    synchronized boolean expire(String endpoint) {
      Long advertiser = owners.remove(endpoint);
      if (advertiser == null) return false;
      expired.put(endpoint, advertiser);
      return true;
    }

    synchronized boolean end(String endpoint, long advertiser) {
      expired.remove(endpoint, advertiser);
      return owners.remove(endpoint, advertiser);
    }

    synchronized void forget(String endpoint) { owners.remove(endpoint); }

    synchronized void newAdvertiser() { expired.clear(); }

    synchronized void clear() { owners.clear(); expired.clear(); }
  }
}
