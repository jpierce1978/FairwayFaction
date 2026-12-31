import {
  clubDistances,
  clubsIn,
  DEFAULT_BAG,
  MIN_SHOTS_FOR_TYPICAL,
  type SavedShot,
} from '@/domains/rounds/clubs';

const fix = { point: { latitude: 0, longitude: 0 }, measuredAtMs: 1, horizontalAccuracyMeters: 3 };
const shot = (club: string, distanceYards: number, counts = true): SavedShot => ({
  counts,
  shot: {
    id: `${club}-${distanceYards}`,
    context: { roundId: 'r', roundPlayerId: 'p', holeId: 'h' },
    start: fix,
    end: fix,
    distanceYards,
    endpointAccuracySumMeters: 6,
    club,
    savedAtMs: 1,
  },
});
const find = (shots: SavedShot[], id: string, bag: readonly string[] = DEFAULT_BAG) =>
  clubDistances(shots, bag).find((c) => c.club.id === id);

describe('club distances', () => {
  it('names no typical distance until there are enough shots', () => {
    const four = [150, 155, 160, 165].map((y) => shot('7-iron', y));
    expect(four).toHaveLength(MIN_SHOTS_FOR_TYPICAL - 1);
    expect(find(four, '7-iron')).toMatchObject({
      shots: 4,
      typical: null,
      shortest: 150,
      longest: 165,
    });
    expect(find([...four, shot('7-iron', 20)], '7-iron')?.typical).toBe(155);
  });

  it('takes the middle of an even number of shots', () => {
    const six = [100, 110, 120, 131, 140, 150].map((y) => shot('gap-wedge', y));
    expect(find(six, 'gap-wedge')?.typical).toBe(126);
  });

  it('leaves out mishits, but keeps the club listed', () => {
    const shots = [shot('driver', 240), shot('driver', 40, false)];
    expect(find(shots, 'driver')).toMatchObject({ shots: 1, shortest: 240, longest: 240 });
    expect(find([shot('3-iron', 180, false)], '3-iron')).toMatchObject({
      inBag: false,
      shots: 0,
      longest: null,
    });
  });

  it('lists the bag longest club first, plus any other club with shots', () => {
    const ids = clubDistances([shot('3-iron', 190)], ['lob-wedge', 'driver']).map((c) => c.club.id);
    expect(ids).toEqual(['driver', '3-iron', 'lob-wedge']);
    expect(clubsIn(['nonsense', 'driver']).map((c) => c.id)).toEqual(['driver']);
  });
});
