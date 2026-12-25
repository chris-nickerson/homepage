import type { Simulation } from "../simulation/simulation";
import { $, onBackdropPress } from "./dom";

interface Page {
  simulation: () => Simulation | undefined;
  beforeOpen: () => void;
  /** Called as a sheet opens, and when one has closed onto the flight. */
  onChange: () => void;
}

/** The dialogs that open over the flight, one at a time. The flight waits behind an open sheet and
 * then carries on as it was. */
export function createSheets({ simulation, beforeOpen, onChange }: Page) {
  let current: HTMLDialogElement | undefined;

  function closeSheet() {
    if (!current) return;
    current.close();
    current = undefined;
    simulation()?.hold(false);
    onChange();
  }
  function openSheet(id: string) {
    beforeOpen();
    const dialog = $<HTMLDialogElement>(id);
    current?.close();
    current = dialog;
    simulation()?.hold(true);
    // If this hides the button that has the focus, the scene takes it. The dialog, opening after, gives it
    // back there when it closes.
    onChange();
    dialog.showModal();
    dialog.scrollTop = 0;
  }
  document
    .querySelectorAll<HTMLButtonElement>("[data-open]")
    .forEach((button) =>
      button.addEventListener("click", () => openSheet(button.dataset.open!)),
    );
  const sheets = document.querySelectorAll<HTMLDialogElement>("dialog.sheet");
  sheets.forEach((dialog) => {
    dialog.querySelector(".close")!.addEventListener("click", closeSheet);
    onBackdropPress(dialog, closeSheet);
    dialog.addEventListener("close", () => {
      // Replacing one sheet queues its close event after the next sheet opens.
      if (current === dialog && !dialog.open) closeSheet();
    });
  });
  return {
    openSheet,
    closeSheet,
    currentSheet: () => current,
  };
}
