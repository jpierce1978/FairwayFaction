import {
  backedUpStore,
  type BackupState,
  type BackupStore,
  type SavedFile,
} from '@/infrastructure/database/sqlite/backedUpStore';

const bytes = (n: number) => new Uint8Array([n]);

function memory(start: SavedFile | null = null) {
  const kept = {
    copy: start,
    down: false,
    peek: () => kept.read(),
    read: async () => {
      if (kept.down) throw new Error('no signal');
      return kept.copy;
    },
    write: async (copy: SavedFile) => {
      if (kept.down) throw new Error('no signal');
      kept.copy = copy;
    },
  };
  return kept satisfies BackupStore;
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const quick = { patienceMs: 10, retryMs: 1 };

describe('backed up store', () => {
  it('brings the rounds back after the browser forgot them', async () => {
    const backup = memory();
    const store = backedUpStore(memory(), backup, quick);
    expect(await store.load()).toBeNull();
    await store.save(bytes(1));
    await store.save(bytes(2));
    await settle();
    expect(await backedUpStore(memory(), backup, quick).load()).toEqual(bytes(2));
  });

  it('keeps saving without a signal and catches up when it returns', async () => {
    const backup = memory();
    const local = memory();
    const seen: BackupState[] = [];
    const store = backedUpStore(local, backup, { ...quick, onState: (s) => seen.push(s) });
    await store.load();
    backup.down = true;
    await store.save(bytes(1));
    await store.save(bytes(2));
    await settle();
    expect(local.copy?.file).toEqual(bytes(2));
    expect(seen.at(-1)).toBe('waiting');
    backup.down = false;
    await settle();
    expect(backup.copy).toMatchObject({ rev: 2, file: bytes(2) });
    expect(seen.at(-1)).toBe('saved');
  });

  it('opens the newer browser copy, and sends it up, when the backup is behind', async () => {
    const backup = memory({ rev: 1, file: bytes(1) });
    const local = memory({ rev: 3, file: bytes(3) });
    expect(await backedUpStore(local, backup, quick).load()).toEqual(bytes(3));
    await settle();
    expect(backup.copy?.rev).toBe(3);
  });

  it('opens the browser copy when there is no signal', async () => {
    const backup = memory();
    backup.down = true;
    const local = memory({ rev: 3, file: bytes(3) });
    expect(await backedUpStore(local, backup, quick).load()).toEqual(bytes(3));
  });

  it('refuses to start empty when it cannot tell whether rounds are backed up', async () => {
    const backup = memory({ rev: 5, file: bytes(5) });
    backup.down = true;
    const store = backedUpStore(memory(), backup, quick);
    await expect(store.load()).rejects.toThrow('no signal');
    backup.down = false;
    expect(await store.load()).toEqual(bytes(5));
  });

  it('never writes over a newer copy from another window', async () => {
    const backup = memory({ rev: 1, file: bytes(1) });
    const seen: BackupState[] = [];
    const old = backedUpStore(memory(), backup, { ...quick, onState: (s) => seen.push(s) });
    await old.load();
    const other = backedUpStore(memory(), backup, quick);
    await other.load();
    await other.save(bytes(2));
    await settle();
    await old.save(bytes(9));
    await settle();
    expect(backup.copy?.file).toEqual(bytes(2));
    expect(seen.at(-1)).toBe('elsewhere');
  });

  it('keeps backing up when its own copy arrived but the answer was lost', async () => {
    const backup = memory();
    const seen: BackupState[] = [];
    const store = backedUpStore(memory(), backup, { ...quick, onState: (s) => seen.push(s) });
    await store.load();
    const write = backup.write;
    let lost = 0;
    backup.write = async (copy) => {
      await write(copy);
      if (lost++ < 3) throw new Error('The backup did not answer.');
    };
    await store.save(bytes(1));
    await settle();
    await store.save(bytes(2));
    await settle();
    expect(backup.copy?.file).toEqual(bytes(2));
    expect(seen).not.toContain('elsewhere');
    expect(seen.at(-1)).toBe('saved');
  });

  it('keeps backing up when a copy it gave up on lands late', async () => {
    const backup = memory();
    const seen: BackupState[] = [];
    const store = backedUpStore(memory(), backup, { ...quick, onState: (s) => seen.push(s) });
    await store.load();
    const write = backup.write;
    const held: SavedFile[] = [];
    backup.write = async (copy) => {
      held.push(copy);
      throw new Error('The backup did not answer.');
    };
    await store.save(bytes(1));
    backup.write = write;
    backup.copy = held[0] ?? null;
    await store.save(bytes(2));
    await settle();
    expect(backup.copy?.file).toEqual(bytes(2));
    expect(seen).not.toContain('elsewhere');
  });

  it('reports a change the browser could not store', async () => {
    const local = memory();
    const store = backedUpStore(local, memory(), quick);
    await store.load();
    local.down = true;
    await expect(store.save(bytes(1))).rejects.toThrow();
  });
});
