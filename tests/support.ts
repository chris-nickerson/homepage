import assert from "node:assert/strict";
import type { BufferAttribute, BufferGeometry, Points } from "three";

/** An effect with nothing to show draws nothing and leaves its buffer alone. */
export function expectIdle(mesh: Points<BufferGeometry>, tick: () => void) {
  const buffer = mesh.geometry.getAttribute("position") as BufferAttribute;
  const { version } = buffer;
  for (let i = 0; i < 120; i++) tick();
  assert.equal(buffer.version, version);
  assert.equal(mesh.visible, false);
  assert.equal(mesh.geometry.drawRange.count, 0);
}
