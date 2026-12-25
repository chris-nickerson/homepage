// Checks what `vite build` wrote. `public/_headers` explains why `404.html` and the names under
// `assets/` matter.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";

for (const file of [
  "404.html",
  "_headers",
  "_redirects",
  "THIRD_PARTY_NOTICES.txt",
])
  assert.ok(existsSync(`dist/${file}`), `dist/${file} is missing`);
// Browsers keep the files under `assets/` for a year, so a changed file needs a new name. Vite puts a hash
// in the names it writes, but copies `public/` as it is.
assert.ok(!existsSync("public/assets"), "public/assets would have no hashes");
for (const file of readdirSync("dist/assets")) {
  assert.match(
    file,
    /-[\w-]{8}\.\w+(\.map)?$/,
    `${file} has no hash in its name`,
  );
  assert.notEqual(
    file,
    "three-CaNxcHgD.js",
    `an edge may still hold the homepage as ${file}`,
  );
}
