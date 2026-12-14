import { duaId, duaUiState, formatSec, primaryAction } from '../src/features/dua/duaPlayerState';

describe('v11.2.0 dua player state', () => {
  it('only the active dua shows playing/paused; others are idle; pending shows loading', () => {
    const pb = { id: duaId('tawaf-yemeni'), playing: true, positionSec: 7, durationSec: 28 };
    expect(duaUiState(pb, 'tawaf-yemeni')).toMatchObject({ status: 'playing', positionSec: 7, durationSec: 28 });
    expect(duaUiState(pb, 'tawaf-yemeni').progress).toBeCloseTo(0.25);
    expect(duaUiState(pb, 'sai-safa').status).toBe('idle');
    expect(duaUiState({ ...pb, id: null, playing: false }, 'sai-safa', 'sai-safa').status).toBe('loading');
    expect(duaUiState({ ...pb, playing: false }, 'tawaf-yemeni').status).toBe('paused');
  });
  it('clamps progress and handles unknown duration', () => {
    const over = duaUiState({ id: duaId('a'), playing: true, positionSec: 99, durationSec: 10 }, 'a');
    expect(over.progress).toBe(1);
    expect(duaUiState({ id: duaId('a'), playing: true, positionSec: 3, durationSec: 0 }, 'a').progress).toBe(0);
  });
  it('maps status to the primary action and formats time', () => {
    expect(primaryAction('idle')).toBe('play');
    expect(primaryAction('loading')).toBe('play');
    expect(primaryAction('playing')).toBe('pause');
    expect(primaryAction('paused')).toBe('resume');
    expect(formatSec(0)).toBe('0:00');
    expect(formatSec(65.4)).toBe('1:05');
  });
});
