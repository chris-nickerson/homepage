import test from "node:test";
import assert from "node:assert/strict";
import { renderParagraphs } from "../src/page/profile-view";

test("profile paragraphs render markup as literal text", (t) => {
  // Just enough DOM to see how a paragraph's content is set.
  const paragraphs: Record<string, string>[] = [];
  Object.assign(globalThis, { document: { createElement: () => ({}) } });
  t.after(() => Reflect.deleteProperty(globalThis, "document"));
  const host = {
    replaceChildren() {},
    append: (p: Record<string, string>) => paragraphs.push(p),
  } as unknown as HTMLElement;
  renderParagraphs(host, "A <em>draft</em>.\n\nSecond paragraph.\n");
  assert.deepEqual(paragraphs, [
    { textContent: "A <em>draft</em>." },
    { textContent: "Second paragraph." },
  ]);
});
