import { PublicLinkWake } from '../src/mesh/PublicLinkWake';

it('wakes for a replacement peer at constant count and coalesces native events with polls', () => {
  jest.useFakeTimers();
  const wake = jest.fn();
  const links = new PublicLinkWake(wake);
  try {
    links.connected();
    links.pollGrowth();
    expect(wake).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(500);
    for (let i = 0; i < 30; i++) links.connected();
    jest.advanceTimersByTime(4499);
    expect(wake).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledTimes(2);
    links.connected();
    links.reset();
    jest.advanceTimersByTime(6000);
    expect(wake).toHaveBeenCalledTimes(2);
    links.pollGrowth();
    expect(wake).toHaveBeenCalledTimes(3);
  } finally {
    links.reset();
    jest.useRealTimers();
  }
});


it('retains poll-only link growth during an existing wake cooldown', () => {
  jest.useFakeTimers();
  const wake = jest.fn();
  const links = new PublicLinkWake(wake);
  try {
    links.connected();
    jest.advanceTimersByTime(1_000);
    // A second link appears in getLinks without a native connected event.
    links.pollGrowth();
    jest.advanceTimersByTime(1_000);
    links.pollGrowth(); // Additional growth still shares one trailing wake.
    jest.advanceTimersByTime(2_999);
    expect(wake).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(wake).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(10_000);
    expect(wake).toHaveBeenCalledTimes(2);
  } finally {
    links.reset();
    jest.useRealTimers();
  }
});
