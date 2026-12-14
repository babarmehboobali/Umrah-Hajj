package com.smartpathapps.umrahp2p;

/** Standalone host regression. Run with java -ea after compiling with NearbyIngressSessions. */
public final class NearbyIngressSessionsTest {
  public static void main(String[] args) {
    NearbyIngressSessions sessions = new NearbyIngressSessions();
    String a = sessions.begin("endpoint-A");
    String b = sessions.begin("endpoint-B");
    assert !a.equals(b);
    assert sessions.activeToken("endpoint-A") == null;
    assert sessions.activeToken("unowned-endpoint") == null;
    assert sessions.connected("unowned-endpoint") == null;
    assert sessions.liveToken("endpoint-A", a) == null;
    assert sessions.connected("endpoint-A").equals(a);
    assert sessions.activeToken("endpoint-A").equals(a);
    assert sessions.binding(a) == null; // Ordinary transport is healthy even without a media binding.
    assert sessions.connected("endpoint-B").equals(b);
    assert sessions.liveToken("endpoint-A", b) == null;
    assert sessions.end("endpoint-A").equals(a);
    assert sessions.activeToken("endpoint-A") == null;
    String replacement = sessions.begin("endpoint-A");
    sessions.abandonPending("endpoint-A", a);
    assert !sessions.owns("endpoint-A", a);
    assert sessions.connected("endpoint-A").equals(replacement);
    assert sessions.liveToken("endpoint-A", a) == null;
    assert sessions.liveToken("endpoint-B", b).equals(b);
    sessions.clear();
    assert sessions.liveToken("endpoint-A", replacement) == null;
    assert sessions.connected("endpoint-B") == null;
    String failed = sessions.begin("endpoint-A");
    sessions.abandonPending("endpoint-A", failed);
    assert !sessions.owns("endpoint-A", failed);
    byte[] channel = new byte[32];
    java.util.Arrays.fill(channel, (byte) 0xE1);
    String left = sessions.begin("left", channel), right = sessions.begin("right", channel);
    assert sessions.binding(left) == null;
    sessions.connected("left");
    sessions.connected("right");
    String binding = sessions.binding(left);
    assert binding.length() == 64 && binding.equals(sessions.binding(right));
    assert sessions.endpointFor(left, binding).equals("left");
    assert sessions.endpointFor(left, "mismatch") == null;
    String fresh = sessions.begin("left", new byte[32]);
    sessions.connected("left");
    assert sessions.endpointFor(left, binding) == null;
    assert sessions.endpointFor(fresh, binding) == null;
    String shortAuth = sessions.begin("short", new byte[4]);
    sessions.connected("short");
    assert sessions.binding(shortAuth) == null;
    NearbyIngressSessions.Incoming inbound = new NearbyIngressSessions.Incoming();
    assert !inbound.begin("scope", 1, false); // Radio/permission gate closed before initiation.
    assert !inbound.owns("scope", 1);
    assert inbound.begin("scope", 1, true);
    assert inbound.expire("scope");
    assert !inbound.begin("scope", 1, true); // Old advertiser has not confirmed termination.
    assert !inbound.owns("scope", 1);
    inbound.newAdvertiser();
    assert inbound.begin("scope", 2, true);
    assert !inbound.end("scope", 1); // An old disconnect cannot clear a replacement.
    assert inbound.owns("scope", 2);
    assert inbound.end("scope", 2);
    assert inbound.begin("retry", 2, true);
    assert inbound.expire("retry");
    assert !inbound.end("retry", 2); // Terminal callback lifts quarantine only.
    assert inbound.begin("retry", 2, true);
    // An accept Task may fail before the advertiser receives a terminal lifecycle callback.
    assert inbound.begin("accept-failure", 2, true);
    assert inbound.expire("accept-failure");
    assert !inbound.begin("accept-failure", 2, true);
    assert !inbound.end("accept-failure", 2);
    assert inbound.begin("accept-failure", 2, true);
    NearbyIngressSessions.Start advertiser = new NearbyIngressSessions.Start();
    NearbyIngressSessions.Start discovery = new NearbyIngressSessions.Start();
    long firstAdvertising = advertiser.begin();
    long firstDiscovery = discovery.begin();
    assert firstAdvertising != 0 && firstDiscovery != 0;
    // Foreground/radio callback races startup: no second listener and no phantom ALREADY_ADVERTISING.
    assert advertiser.begin() == 0;
    assert discovery.begin() == 0;
    assert advertiser.complete(firstAdvertising, true);
    assert discovery.complete(firstDiscovery, false);
    assert discovery.begin() != 0;
    assert advertiser.begin() == 0; // Discovery-only retry preserves the advertiser.
    assert advertiser.active();
    advertiser.reset(); // User parks the radio or mesh stops.
    long replacementAdvertising = advertiser.begin();
    assert replacementAdvertising != firstAdvertising;
    assert !advertiser.complete(firstAdvertising, true);
    assert !advertiser.active();
    assert advertiser.complete(replacementAdvertising, true);
    assert advertiser.active();
    NearbyIngressSessions.RequestQueue requests = new NearbyIngressSessions.RequestQueue();
    assert requests.offer("first");
    assert requests.offer("second");
    assert requests.offer("third");
    assert requests.take(1).equals("first");
    assert requests.take(2) == null; // SDK request submitted, local accept still pending.
    requests.initiated("first", 3);
    requests.initiated("incoming", 4);
    assert !requests.release("first", 1); // Original request task completes after initiation.
    assert requests.take(5) == null;
    assert !requests.release("first", 3);
    assert requests.take(6) == null; // Incoming accept Task must finish as well.
    assert requests.release("incoming", 4);
    assert requests.take(7).equals("second");
    assert requests.offer("second"); // Repeated discovery cannot duplicate the active endpoint.
    requests.lost("second"); // Discovery loss cannot unlock a still pending SDK call.
    assert requests.take(8) == null;
    assert requests.release("second", 7); // Terminal, failure or deadline.
    assert requests.take(9).equals("third");
    for (int i = 0; i < NearbyIngressSessions.RequestQueue.MAX_WAITING; i++) assert requests.offer("peer-" + i);
    assert requests.offer("peer-0");
    assert !requests.offer("overflow");
    requests.lost("peer-0");
    assert requests.offer("overflow");
    assert requests.release("third", 9);
    assert requests.take(10).equals("peer-1"); // FIFO after losing a waiting endpoint.
    requests.clear(); // Terminating the session clears all pending work and invalidates old callbacks.
    assert requests.offer("peer-1");
    assert requests.take(11).equals("peer-1");
    assert requests.offer("new");
    assert !requests.release("peer-1", 10);
    assert requests.release("peer-1", 11);
    assert requests.take(12).equals("new");
    System.out.println("Nearby connection and startup lifetime checks passed");
  }
}
