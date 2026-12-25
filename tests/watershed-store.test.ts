import assert from "node:assert/strict";
import test from "node:test";
import { Watershed } from "../src/simulation/land/watershed";
import { WatershedStore } from "../src/simulation/land/watershed-store";

/** Browser storage that holds one value, which a test can read and replace. */
function memoryStorage(saved: string | null = null) {
  const memory = {
    saved,
    open: () => ({
      getItem: () => memory.saved,
      setItem: (_key: string, value: string) => {
        memory.saved = value;
      },
    }),
  };
  return memory;
}

test("a stale tab cannot save over newer progress or resurrect a reset", () => {
  const memory = memoryStorage();
  const a = new WatershedStore(memory.open, () => false),
    b = new WatershedStore(memory.open, () => false);
  const old = new Watershed(),
    current = new Watershed();
  a.refresh(old);
  b.refresh(current);
  current.deposit(0, 0, 10);
  b.save(current, "periodic");
  a.save(old, "periodic");
  const loaded = new Watershed();
  new WatershedStore(memory.open, () => false).refresh(loaded);
  assert.equal(loaded.delivered, 10);
  old.clear();
  a.save(old, "reset");
  current.deposit(0, 0, 3);
  b.save(current, "periodic");
  new WatershedStore(memory.open, () => false).refresh(loaded);
  assert.equal(loaded.delivered, 0);
  assert.equal(current.delivered, 0);
  current.deposit(0, 0, 4);
  b.save(current, "periodic");
  new WatershedStore(memory.open, () => false).refresh(loaded);
  assert.equal(loaded.delivered, 4);
});

for (const corrupt of ["{", "null", "{}", '{"version":1,"delivered":-1}'])
  test(`corrupt data can be replaced: ${corrupt}`, () => {
    const memory = memoryStorage(corrupt);
    const store = new WatershedStore(memory.open, () => false);
    const watershed = new Watershed();
    store.refresh(watershed);
    assert.equal(store.available, true);
    store.save(watershed, "periodic");
    assert.equal(JSON.parse(memory.saved!).version, 1);
  });

test("an unreadable save version preserves the live flight and the foreign snapshot", () => {
  const memory = memoryStorage();
  const store = new WatershedStore(memory.open, () => false);
  const watershed = new Watershed();
  watershed.deposit(0, 0, 5);
  memory.saved = '{"version":2}';
  store.refresh(watershed);
  store.save(watershed, "periodic");
  assert.equal(watershed.delivered, 5);
  assert.equal(store.available, false);
  assert.equal(memory.saved, '{"version":2}');
  memory.saved = null;
  store.refresh(watershed);
  assert.equal(store.available, true);
  assert.equal(watershed.delivered, 0);
});

test("evaporation in a passive tab cannot roll back watering in the active tab", () => {
  const memory = memoryStorage();
  const active = new Watershed(),
    passive = new Watershed();
  const writer = new WatershedStore(memory.open, () => false),
    observer = new WatershedStore(memory.open, () => false);
  active.deposit(0, 0, 20);
  active.moisture[0] = 20;
  writer.save(active, "periodic");
  observer.refresh(passive);
  const original = memory.saved;
  active.deposit(0, 0, 4);
  passive.step(5);
  observer.save(passive, "periodic");
  assert.equal(memory.saved, original);
  writer.save(active, "periodic");
  observer.refresh(passive);
  assert.equal(passive.delivered, 24);
});

test("a focused flight persists evaporation even without depositing more water", () => {
  const original = new Watershed();
  original.moisture[0] = 20;
  const memory = memoryStorage(JSON.stringify(original.snapshot()));
  const store = new WatershedStore(memory.open, () => true);
  const active = new Watershed();
  store.refresh(active);
  active.step(5);
  store.save(active, "periodic");
  const next = new Watershed();
  new WatershedStore(memory.open, () => false).refresh(next);
  assert.ok(next.moisture[0] < 20);
  assert.ok(Math.abs(next.moisture[0] - active.moisture[0]) < 0.001);
});

test("the outgoing window flushes its final soil change even after losing focus", () => {
  const basin = new Watershed();
  basin.moisture[0] = 10;
  const memory = memoryStorage(JSON.stringify(basin.snapshot()));
  const store = new WatershedStore(memory.open, () => false);
  store.refresh(basin);
  basin.step(5);
  store.save(basin, "blur");
  assert.ok(JSON.parse(memory.saved!).moisture[0] < 10);
  memory.saved = '{"version":2}';
  store.save(basin, "blur");
  assert.equal(memory.saved, '{"version":2}');
  basin.clear();
  store.save(basin, "reset");
  assert.equal(JSON.parse(memory.saved!).version, 1);
  assert.equal(JSON.parse(memory.saved!).delivered, 0);
});

test("an idle tab retains the failed write status until a write succeeds", () => {
  let focused = true,
    full = true;
  const store = new WatershedStore(
    () => ({
      getItem: () => null,
      setItem: () => {
        if (full) throw new Error("quota full");
      },
    }),
    () => focused,
  );
  const watershed = new Watershed();
  store.save(watershed, "periodic");
  assert.equal(store.available, false);
  focused = false;
  store.save(watershed, "periodic");
  assert.equal(store.available, false);
  focused = true;
  full = false;
  watershed.deposit(0, 0, 1);
  store.save(watershed, "periodic");
  assert.equal(store.available, true);
});
