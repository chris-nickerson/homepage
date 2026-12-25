import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isAircraftId } from "../src/fleet";
import { profile } from "../src/page/profile";
import { groves } from "../src/simulation/inlet/groves";
import { places } from "../src/simulation/inlet/places";

// The page, the TypeScript, and the browser tests refer to one another by
// string. These checks name the broken reference without launching a browser.
const read = (path: string) => readFileSync(path, "utf8");
const sources = (dir: string, extension: RegExp) =>
  readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((name) => extension.test(name))
    .map((name) => ({ name: `${dir}/${name}`, text: read(`${dir}/${name}`) }));
const all = (text: string, pattern: RegExp) =>
  [...text.matchAll(pattern)].map((match) => match[1]);

const page = read("index.html");
const ids = new Set(all(page, /\sid="([^"]+)"/g));
const dialogs = new Set(all(page, /<dialog\b[^>]*?\sid="([^"]+)"/g));
const browserTests = sources("e2e", /\.ts$/);

test("every element the source looks up by a literal id is on the page", () => {
  assert.ok(ids.has("experience") && dialogs.has("places"));
  for (const { name, text } of sources("src", /\.ts$/))
    for (const id of [
      ...all(text, /(?:\$(?:<\w+>)?|getElementById)\(\s*"([^"]+)"\s*\)/g),
      ...all(text, /querySelector(?:All)?(?:<\w+>)?\(\s*"#([\w-]+)/g),
    ])
      assert.ok(ids.has(id), `${name} looks up #${id}`);
  for (const id of all(read("src/main.ts"), /openSheet\("([^"]+)"\)/g))
    assert.ok(dialogs.has(id), `main.ts opens a missing dialog, ${id}`);
});

test("page buttons name a real dialog or place", () => {
  const opens = all(page, /data-open="([^"]+)"/g);
  assert.ok(opens.includes("places"));
  for (const id of opens)
    assert.ok(dialogs.has(id), `data-open="${id}" needs <dialog id="${id}">`);
  for (const id of all(page, /data-(?:visit|story)="([^"]+)"/g))
    assert.ok(Object.hasOwn(places, id), `no place named ${id}`);
  // profile-view.ts fills a copy of this card for each place, and the page stops if a blank is missing.
  // "Fly in" starts disabled, because no flight has loaded yet.
  const card = page.match(/<template id="place-card">[^]*?<\/template>/)![0];
  for (const blank of [
    "<use></use>",
    '<p class="sheet-kicker"></p>',
    "<h3></h3>",
    '<p class="place-summary"></p>',
    "<button data-visit disabled>",
    "<button data-story>",
  ])
    assert.ok(card.includes(blank), `the place card has no ${blank}`);
});

test("flight buttons announce their shortcut keys", () => {
  const announced = Object.fromEntries(
    [...page.matchAll(/<button\b[^>]*\bid="([^"]+)"[^>]*>/g)].flatMap(
      ([tag, id]) =>
        all(tag, /aria-keyshortcuts="([^"]+)"/g).map((key) => [id, key]),
    ),
  );
  assert.deepEqual(announced, {
    autopilot: "Escape",
    "end-run": "Escape",
    "reset-view": "R",
    flyby: "V",
    "postcard-camera": "C",
    view: "M",
    storm: "T",
    pause: "P",
  });
  const handled = all(read("src/page/flight-controls.ts"), /\bk === "(\w+)"/g);
  assert.deepEqual(
    new Set(Object.values(announced).map((key) => key.toLowerCase())),
    new Set(handled),
  );
});

test("each place has an illustration in the sprite, and one in its story", () => {
  const prints = new Set(
    all(read("public/places.svg"), /<symbol\b[^>]*\bid="([^"]+)"/g),
  );
  const references = all(page, /href="\.\/places\.svg#([^"]+)"/g);
  for (const id of Object.keys(places)) {
    assert.ok(prints.has(id), `missing illustration for ${id}`);
    assert.equal(
      references.filter((place) => place === id).length,
      1,
      `expected a story illustration for ${id}`,
    );
  }
});

test("browser tests select elements that exist", () => {
  let checked = 0;
  for (const { name, text } of browserTests) {
    for (const id of all(text, /["'`\s,(]#([a-z][\w-]*)/g)) {
      if (/^[0-9a-f]{3,8}$/.test(id)) continue;
      assert.ok(ids.has(id), `${name} selects #${id}`);
      checked++;
    }
    for (const [, attribute, value] of text.matchAll(
      /\[data-(\w+)=["']([a-z-]+)["']\]/g,
    )) {
      // hangar.ts builds the hangar's buttons, one per aircraft in the fleet.
      if (attribute === "aircraft") {
        assert.ok(isAircraftId(value), `${name} selects aircraft ${value}`);
        continue;
      }
      // profile-view.ts builds the directory's buttons, a visit and a story for each place.
      if (attribute === "visit" || attribute === "story") {
        assert.ok(
          Object.hasOwn(places, value),
          `${name} selects place ${value}`,
        );
        continue;
      }
      assert.ok(
        page.includes(`data-${attribute}="${value}"`),
        `${name} selects [data-${attribute}="${value}"]`,
      );
    }
  }
  assert.ok(checked > 50, `only ${checked} references were found`);
});

test("flight chart markers follow the inlet destinations at eight metres per pixel", () => {
  const markers = [
    ...page.matchAll(/data-chart-place="(\w+)"\s+cx="(\d+)"\s+cy="(\d+)"/g),
  ];
  assert.equal(markers.length, Object.keys(places).length);
  for (const [id, place] of Object.entries(places)) {
    const marker = markers.find(([, name]) => name === id);
    assert.ok(marker, id);
    assert.equal(Number(marker[2]), Math.round(place.x / 8 + 810));
    assert.equal(Number(marker[3]), Math.round(place.z / 8 + 400));
  }
});

test("the words for a run give the right number of groves", () => {
  const numbers = ["zero", "one", "two", "three", "four", "five", "six"];
  for (const { name, text } of sources("src/page", /\.ts$/))
    for (const word of all(text, /\ball (\w+) groves\b/gi)) {
      const count = numbers.indexOf(word.toLowerCase());
      if (count >= 0) assert.equal(count, groves.length, name);
    }
});

test("words that a script fills in are not also written on the page", () => {
  // The scene is named before any flight loads. The rest are status lines and readings.
  const written = new Set(
    `scene world-status performance power-value watered flowers
    released altitude airspeed vertical-speed load-factor`.split(/\s+/),
  );
  const target = String.raw`\$(?:<\w+>)?\("([\w-]+)"\)(?:\s*\.querySelector\("(\w+)"\)!)?`;
  const fills = [
    String.raw`(?:setText|render\w+)\(\s*${target}`,
    String.raw`${target}\s*\.(?:textContent =|replaceChildren\()`,
  ];
  const labels = String.raw`${target}\s*\.setAttribute\(\s*"aria-label"`;
  const code = sources("src", /\.ts$/)
    .map(({ text }) => text)
    .join("\n");
  const targets = (pattern: string) =>
    [...code.matchAll(new RegExp(pattern, "g"))].filter(
      ([, id]) => !written.has(id),
    );
  const element = (id: string) =>
    page.match(new RegExp(`<(\\w+)[^>]*\\sid="${id}"[^>]*>[^]*?</\\1>`))![0];

  const filled = fills.flatMap(targets);
  assert.ok(filled.length > 30, `only ${filled.length} were found`);
  for (const [, id, child] of filled)
    assert.match(
      element(id),
      child ? new RegExp(`<${child}></${child}>`) : /^<[^>]*><\//,
      `a script fills in #${id}`,
    );
  const labelled = targets(labels);
  assert.ok(labelled.length > 4, `only ${labelled.length} were found`);
  for (const [, id] of labelled)
    assert.doesNotMatch(
      element(id),
      /^<[^>]*\saria-label=/,
      `a script labels #${id}`,
    );
});

test("every profile link is an HTTPS address", () => {
  // The page shows these as written, so an insecure or relative address would ship.
  // "https:host/path" parses as a URL but a page resolves it as a relative path, so require the slashes.
  for (const { label, url } of [profile.bio.link, ...profile.links])
    assert.match(url, /^https:\/\/[^/]/, label);
});

test("external links in the page open in a new tab without an opener", () => {
  for (const [tag, url] of page.matchAll(
    /<a\s[^>]*?\bhref="\s*((?:\w+:)?\/\/[^"]+)"[^>]*>/g,
  )) {
    assert.match(url, /^https:/, url);
    assert.match(tag, /\btarget="_blank"/, url);
    assert.match(tag, /\brel="[^"]*\bnoopener\b/, url);
  }
});
