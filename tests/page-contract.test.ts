import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { isAircraftId } from "../src/fleet";
import { profile } from "../src/profile";
import { places } from "../src/places";

// The page, the TypeScript, and the browser tests refer to one another by
// string. These checks name the broken reference without launching a browser.
const read = (path: string) => readFileSync(path, "utf8");
const sources = (dir: string, extension: RegExp) =>
  readdirSync(dir)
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
    for (const id of all(
      text,
      /(?:\$(?:<\w+>)?|getElementById)\(\s*"([^"]+)"\s*\)/g,
    ))
      assert.ok(ids.has(id), `${name} looks up #${id}`);
  for (const id of all(read("src/main.ts"), /openDialog\("([^"]+)"\)/g))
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

test("browser tests select elements and simulation members that exist", () => {
  const simulation = read("src/simulation.ts");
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
    for (const member of all(text, /\bsim\.(\w+)/g)) {
      assert.match(
        simulation,
        new RegExp(`^  (?:private |readonly |get )*${member}\\b`, "m"),
        `${name} uses Simulation.${member}`,
      );
      checked++;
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

test("every profile link is an HTTPS address", () => {
  // The page lists profile.links as written, so an insecure or relative address would ship.
  // "https:host/path" parses as a URL but a page resolves it as a relative path, so require the slashes.
  for (const { label, url } of profile.links) {
    assert.match(url, /^https:\/\/[^/]/i, label);
    assert.equal(new URL(url).protocol, "https:", label);
  }
});

test("external links in the page open in a new tab without an opener", () => {
  for (const [tag, url] of page.matchAll(
    /<a\s[^>]*?\bhref="(https?:\/\/[^"]+)"[^>]*>/g,
  )) {
    assert.match(tag, /\btarget="_blank"/, url);
    assert.match(tag, /\brel="[^"]*\bnoopener\b/, url);
  }
});
