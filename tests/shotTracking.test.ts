import type { LocationFix } from '../src/domains/courses/gps';
import { beginShot, previewShot, saveShot } from '../src/domains/rounds/shotTracking';
import type { ActiveShot, ShotContext } from '../src/domains/rounds/shotTracking';

const context: ShotContext = { roundId: 'round-a', roundPlayerId: 'player-a', holeId: '7' };
const start: LocationFix = {
  point: { latitude: 0, longitude: 0 },
  measuredAtMs: 1000,
  horizontalAccuracyMeters: 3,
};
const end: LocationFix = {
  point: { latitude: 0, longitude: 0.00195 },
  measuredAtMs: 121_000,
  horizontalAccuracyMeters: 4,
};
const now = 121_100;

function activeShot(): ActiveShot {
  const result = beginShot('shot-1', context, start, 1100);
  if (!result.ok) throw new Error('Invalid fixture');
  return result.value;
}

describe('optional manual GPS shot tracking', () => {
  it('locks the starting fix and context without choosing a club', () => {
    const shot = activeShot();
    expect(shot.context).toEqual(context);
    expect(shot.start).toEqual(start);
    expect(shot.start).not.toBe(start);
    expect(shot.start.point).not.toBe(start.point);
  });

  it('measures a roughly 237-yard straight-line shot after walking to the ball', () => {
    const result = previewShot(activeShot(), context, end, now);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.distanceYards).toBeCloseTo(237.13, 1);
    expect(result.value.endpointAccuracySumMeters).toBe(7);
  });

  it('rejects bad start fixes before tracking', () => {
    expect(beginShot('s', context, start, 30_000)).toEqual({ ok: false, reason: 'stale' });
    expect(beginShot('s', context, { ...start, horizontalAccuracyMeters: 40 }, 1100)).toEqual({
      ok: false,
      reason: 'imprecise',
    });
    expect(beginShot('s', context, { ...start, horizontalAccuracyMeters: null }, 1100)).toEqual({
      ok: false,
      reason: 'unknown-accuracy',
    });
  });

  it('rejects invalid coordinates and missing IDs', () => {
    expect(beginShot('', context, start, 1100)).toEqual({ ok: false, reason: 'invalid-input' });
    expect(
      beginShot('s', context, { ...start, point: { latitude: 91, longitude: 0 } }, 1100),
    ).toEqual({ ok: false, reason: 'invalid-input' });
  });

  it('rejects old, poor-quality, future, and unknown-accuracy end fixes', () => {
    const shot = activeShot();
    expect(previewShot(shot, context, end, now + 20_000)).toEqual({ ok: false, reason: 'stale' });
    expect(previewShot(shot, context, end, now - 200)).toEqual({ ok: false, reason: 'stale' });
    expect(previewShot(shot, context, { ...end, horizontalAccuracyMeters: null }, now)).toEqual({
      ok: false,
      reason: 'unknown-accuracy',
    });
    expect(previewShot(shot, context, { ...end, horizontalAccuracyMeters: 30 }, now)).toEqual({
      ok: false,
      reason: 'imprecise',
    });
  });

  it('does not invent precise yardages within the endpoint uncertainty', () => {
    const short = { ...end, point: { latitude: 0, longitude: 0.00001 } };
    expect(previewShot(activeShot(), context, short, now)).toEqual({
      ok: false,
      reason: 'uncertain-distance',
    });
  });

  it.each([{ roundId: 'round-b' }, { roundPlayerId: 'player-b' }, { holeId: '8' }])(
    'does not move a pending shot to another round, player or hole (%p)',
    (other) => {
      expect(previewShot(activeShot(), { ...context, ...other }, end, now)).toEqual({
        ok: false,
        reason: 'wrong-context',
      });
    },
  );

  it('rejects an endpoint captured before the start', () => {
    expect(previewShot(activeShot(), context, { ...end, measuredAtMs: 999 }, 1100)).toEqual({
      ok: false,
      reason: 'end-before-start',
    });
  });

  it('requires explicit club selection when saving and retains a stable shot ID', () => {
    const shot = activeShot();
    expect(saveShot(shot, context, end, ' ', now)).toEqual({
      ok: false,
      reason: 'select-club',
    });
    const saved = saveShot(shot, context, end, ' Driver ', now);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(saved.value.id).toBe('shot-1');
    expect(saved.value.club).toBe('Driver');
    expect(saved.value.context).toEqual(context);
    expect(saved.value.savedAtMs).toBe(now);
    expect(saveShot(shot, context, end, 'Driver', now)).toEqual(saved);
  });
});
