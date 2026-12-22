/** The element with this id. The page contract test checks that every id used here exists. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/** Writes to the page only when the text has changed. */
export function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}
