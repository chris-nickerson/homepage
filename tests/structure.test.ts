import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

/** Every static import in `src/`, including the ones that only name a type. `main.ts` loads the
 * simulation with a dynamic import, which is left out. */
const imports = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".ts"))
  .flatMap((from) =>
    [
      ...readFileSync(`src/${from}`, "utf8").matchAll(
        /^(?:import|export) (type )?(?:[^"';]*? from )?"([^"]+)"/gm,
      ),
    ].map(([, type, path]) => ({
      from,
      to: path.startsWith(".")
        ? posix.join(posix.dirname(from), path).replace(/(\.ts)?$/, ".ts")
        : path,
      type: !!type,
    })),
  );

test("folders depend on one another in one direction", () => {
  // A module outside any folder stands for itself.
  const owner = (file: string) => file.split("/")[0];
  const needs = new Map<string, Set<string>>();
  for (const { from, to } of imports)
    if (owner(from) !== owner(to))
      needs.set(
        owner(from),
        (needs.get(owner(from)) ?? new Set()).add(owner(to)),
      );
  assert.ok(needs.get("flight")?.has("inlet"));
  const settled = new Set<string>();
  function visit(name: string, path: string[]) {
    assert.ok(!path.includes(name), `a loop: ${[...path, name].join(" → ")}`);
    if (settled.has(name)) return;
    for (const next of needs.get(name) ?? []) visit(next, [...path, name]);
    settled.add(name);
  }
  for (const name of needs.keys()) visit(name, []);
});

test("the page never waits for three.js", () => {
  const reached = new Set(["main.ts"]);
  for (const file of reached)
    for (const { from, to, type } of imports)
      if (from === file && !type) {
        assert.notEqual(to.split("/")[0], "three", `${file} imports three.js`);
        reached.add(to);
      }
  assert.ok(reached.has("page/hangar.ts"));
});
