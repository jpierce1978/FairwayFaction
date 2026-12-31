import { randomBytes } from 'node:crypto';
import { CompressionStream, DecompressionStream } from 'node:stream/web';
import { pageBackup } from '@/infrastructure/database/sqlite/pageBackup.web';

/** A stand-in for the hosting page's storage, with its limit on the size of a document. */
function hostPage() {
  const docs = new Map<string, Record<string, unknown>>();
  const page = { docs, refuse: (_path: string) => false, loseAnswer: (_path: string) => false };
  const doc = (path: string) => ({
    get: async () => ({
      exists: docs.has(path),
      data: () => docs.get(path),
      metadata: { fromCache: false },
    }),
    set: async (data: Record<string, unknown>) => {
      if (JSON.stringify(data).length > 256 * 1024) throw new Error('invalid_argument');
      if (page.refuse(path)) throw new Error('unavailable');
      docs.set(path, data);
      if (page.loseAnswer(path)) throw new Error('unavailable');
    },
    delete: async () => void docs.delete(path),
    collection: (name: string) => ({ doc: (id: string) => doc(`${path}/${name}/${id}`) }),
  });
  const claude = {
    use: async (name: string) => (name === 'db' ? { doc } : { id: async () => 'viewer' }),
  };
  Object.assign(globalThis, { claude, CompressionStream, DecompressionStream });
  return page;
}
const MAIN = 'data/users/viewer/fairwayfaction';
const big = () => new Uint8Array(randomBytes(400_000)); // random, so it stays big when packed
const partsIn = (page: ReturnType<typeof hostPage>) =>
  [...page.docs.keys()].filter((path) => path !== MAIN);

describe('page backup', () => {
  let page: ReturnType<typeof hostPage>;
  beforeEach(() => {
    page = hostPage();
  });
  afterEach(() => jest.restoreAllMocks());

  it('keeps a small file in one document', async () => {
    const file = new Uint8Array([1, 2, 3]);
    await pageBackup().write({ rev: 1, file, by: 'me' });
    expect([...page.docs.keys()]).toEqual([MAIN]);
    expect(await pageBackup().read()).toEqual({ rev: 1, file, by: 'me' });
  });

  it('reads a backup made before parts existed', async () => {
    await pageBackup().write({ rev: 4, file: new Uint8Array([9]) });
    expect(Object.keys(page.docs.get(MAIN)!).sort()).toEqual(['file', 'rev', 'savedAt']);
    expect(await pageBackup().peek()).toEqual({ rev: 4, by: undefined });
  });

  it('splits a file too big for one document and puts it back together', async () => {
    const file = big();
    await pageBackup().write({ rev: 1, file });
    expect(partsIn(page).length).toBeGreaterThan(1);
    const back = await pageBackup().read();
    expect(Buffer.from(back!.file).equals(Buffer.from(file))).toBe(true);
  });

  it('leaves the previous copy whole when a save is cut short', async () => {
    const backup = pageBackup();
    const first = big();
    await backup.write({ rev: 1, file: first });
    page.refuse = (path) => path.endsWith('-1');
    await expect(backup.write({ rev: 2, file: big() })).rejects.toThrow('unavailable');
    const back = await pageBackup().read();
    expect(back!.rev).toBe(1);
    expect(Buffer.from(back!.file).equals(Buffer.from(first))).toBe(true);
  });

  it('keeps the parts of a save whose answer was lost, then tidies up', async () => {
    const backup = pageBackup();
    let now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    page.loseAnswer = (path) => path === MAIN;
    const file = big();
    await expect(backup.write({ rev: 1, file })).rejects.toThrow('unavailable');
    page.loseAnswer = () => false;
    expect(Buffer.from((await pageBackup().read())!.file).equals(Buffer.from(file))).toBe(true);

    await backup.write({ rev: 2, file: big() });
    const inUse = partsIn(page).length / 2;
    now += 200_000;
    await backup.write({ rev: 3, file: big() });
    expect(partsIn(page)).toHaveLength(inUse * 2); // rev 2, just replaced, and rev 3
    // The next visit clears what this one left behind.
    await pageBackup().write({ rev: 4, file: new Uint8Array([1]) });
    now += 200_000;
    await pageBackup().write({ rev: 5, file: new Uint8Array([2]) });
    expect(partsIn(page)).toEqual([]);
  });
});
