/** The element with this id. The page contract test checks that every id used here exists. */
export const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;

/** Writes to the page only when the text has changed. */
export function setText(el: Element, value: string) {
  if (el.textContent !== value) el.textContent = value;
}

/** Whether the visitor steers with a finger, so advice names the stick and not the keys. */
export const steersByTouch = () => matchMedia("(pointer: coarse)").matches;

/** Calls `dismiss` when a dialog's backdrop is pressed. The press must begin there too: selecting text
 * can end past the dialog's edge. */
export function onBackdropPress(
  dialog: HTMLDialogElement,
  dismiss: () => void,
) {
  let began = false;
  const onBackdrop = (event: MouseEvent) => {
    const { left, right, top, bottom } = dialog.getBoundingClientRect();
    return (
      event.target === dialog &&
      (event.clientX < left ||
        event.clientX > right ||
        event.clientY < top ||
        event.clientY > bottom)
    );
  };
  dialog.addEventListener("pointerdown", (event) => {
    began = onBackdrop(event);
  });
  dialog.addEventListener("click", (event) => {
    if (began && onBackdrop(event)) dismiss();
  });
}
