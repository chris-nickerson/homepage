import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isAircraftId } from "../src/fleet";
import { placeContent, profile } from "../src/page/profile";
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
  const routes = ["visit", "story"];
  const anyRoute = new RegExp(`data-(?:${routes.join("|")})="([^"]+)"`, "g");
  for (const id of all(page, anyRoute))
    assert.ok(id in places, `no place named ${id}`);
  for (const id of Object.keys(places))
    for (const route of routes)
      assert.ok(
        page.includes(`data-${route}="${id}"`),
        `${id} has no ${route} button`,
      );
});

test("the directory names each place as its story does", () => {
  const cards = [
    ...page.matchAll(
      /<p class="sheet-kicker">([^<]+)<\/p>\s*<h3>([^<]+)<\/h3>[\s\S]*?data-visit="(\w+)"/g,
    ),
  ].map(([, title, subtitle, id]) => ({ id, title, subtitle }));
  assert.deepEqual(
    cards,
    Object.entries(placeContent).map(([id, { title, subtitle }]) => ({
      id,
      title,
      subtitle,
    })),
  );
});

test("the directory and each story use illustrations from the place sprite", () => {
  const prints = new Set(
    all(read("public/places.svg"), /<symbol\b[^>]*\bid="([^"]+)"/g),
  );
  const references = all(page, /href="\.\/places\.svg#([^"]+)"/g);
  for (const id of Object.keys(places)) {
    assert.ok(prints.has(id), `missing illustration for ${id}`);
    assert.equal(
      references.filter((place) => place === id).length,
      2,
      `expected both a directory and a story illustration for ${id}`,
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

test("no words for a run contradict how many groves it has", () => {
  const numbers = "one two three four five six seven eight nine ten".split(" ");
  const counts = new RegExp(
    `\\b(all |the )?(\\d+|${numbers.join("|")})\\s+groves\\b`,
    "gi",
  );
  for (const { name, text } of [
    { name: "index.html", text: page },
    ...sources("src/page", /\.ts$/),
  ])
    for (const [words, whole, number] of text.matchAll(counts)) {
      const count = numbers.indexOf(number.toLowerCase()) + 1 || Number(number);
      // "All four groves" is a total. "Two groves to go" is only a part of it.
      assert.ok(
        whole ? count === groves.length : count <= groves.length,
        `${name} says "${words}", and there are ${groves.length}`,
      );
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

function assertHttps(url: string) {
  // "https:host/path" parses as a URL but a page resolves it as a relative path, so require the slashes.
  assert.match(url, /^https:\/\/[^/]/i, url);
  assert.ok(URL.canParse(url), url);
}

test("every profile link is an HTTPS address", () => {
  // The page shows these as written, so an insecure or relative address would ship.
  for (const { url } of [profile.bio.link, ...profile.links]) assertHttps(url);
});

test("external links in the page open in a new tab without an opener", () => {
  for (const [tag, url] of page.matchAll(
    /<a\s[^>]*?\bhref="\s*((?:https?:|(?:[a-z]+:)?\/\/)[^"]*)"[^>]*>/gi,
  )) {
    assertHttps(url);
    assert.match(tag, /\btarget="_blank"/, url);
    assert.match(tag, /\brel="[^"]*\bnoopener\b/, url);
  }
});
