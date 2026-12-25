import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { posix } from "node:path";

const sources = readdirSync("src", {
  recursive: true,
  encoding: "utf8",
}).filter((file) => file.endsWith(".ts"));

/** Every static import in `src/`, including the ones that only name a type. `main.ts` loads the
 * simulation with a dynamic import, which is left out. */
const imports = sources.flatMap((from) =>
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

const inSimulation = (file: string) => file.startsWith("simulation/");

test("only main.ts loads the simulation, and the simulation knows nothing of the page", () => {
  for (const { from, to, type } of imports)
    if (inSimulation(from))
      assert.ok(!/^(page\/|main\.ts)/.test(to), `${from} depends on ${to}`);
    else if (inSimulation(to))
      assert.ok(type, `${from} loads ${to}, and may only name its types`);
  const loaders = sources.filter((file) =>
    /\bimport\(/.test(readFileSync(`src/${file}`, "utf8")),
  );
  assert.deepEqual(loaders, ["main.ts"]);
});

test("the simulation's folders depend on one another in one direction", () => {
  const needs = new Map<string, Set<string>>();
  // A module outside any folder stands for itself.
  const owner = (file: string) => file.split("/")[1];
  for (const { from, to } of imports)
    if ([from, to].every(inSimulation) && owner(from) !== owner(to))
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

test("the land and the sky build only on the facts of the inlet", () => {
  for (const folder of ["land", "sky"]) {
    const needs = imports.filter(
      ({ from, to }) =>
        from.startsWith(`simulation/${folder}/`) &&
        /^simulation\/\w+\//.test(to) &&
        !to.startsWith(`simulation/${folder}/`),
    );
    assert.ok(needs.length);
    for (const { from, to } of needs)
      assert.ok(to.startsWith("simulation/inlet/"), `${from} depends on ${to}`);
  }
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

test("the architecture page names files that exist, and every folder of the simulation", () => {
  const page = readFileSync("docs/architecture.md", "utf8");
  const files = ["e2e", "public", "src", "tests"].flatMap((folder) => [
    folder,
    ...readdirSync(folder, { recursive: true, encoding: "utf8" }).map(
      (name) => `${folder}/${name}`,
    ),
  ]);
  files.push("index.html");
  for (const [, name] of page.matchAll(
    /`([\w./-]+?)(?:\/|(?<=\.(?:ts|css|html|png)))`/g,
  ))
    assert.ok(
      files.some((file) => `/${file}`.endsWith(`/${name}`)),
      `there is no ${name}`,
    );
  const folders = page
    .split("## The simulation")[1]
    .matchAll(/^\| `(\w+)\/`/gm);
  assert.deepEqual(
    Array.from(folders, ([, name]) => name).sort(),
    readdirSync("src/simulation")
      .filter((name) => !name.includes("."))
      .sort(),
  );
});
