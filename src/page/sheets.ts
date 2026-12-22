import type { Simulation } from "../simulation";
import type { Soundscape } from "../sound/soundscape";
import { $ } from "./dom";

interface Page {
  simulation: () => Simulation | undefined;
  sound: Soundscape;
  reduced: MediaQueryList;
  beforeOpen: () => void;
  afterClose: () => void;
}

/** The dialogs that open over the flight, one at a time. The flight waits behind an open sheet and
 * then carries on as it was. */
export function createSheets({
  simulation,
  sound,
  reduced,
  beforeOpen,
  afterClose,
}: Page) {
  let session: { dialog: HTMLDialogElement; pauseOnClose: boolean } | undefined;

  function closeSheet() {
    if (!session) return;
    const { dialog, pauseOnClose } = session;
    session = undefined;
    dialog.close();
    simulation()?.setPaused(pauseOnClose);
    afterClose();
  }
  function openSheet(id: string) {
    beforeOpen();
    const sim = simulation();
    const dialog = $<HTMLDialogElement>(id);
    const pauseOnClose =
      session?.pauseOnClose ?? sim?.paused ?? reduced.matches;
    session?.dialog.close();
    session = { dialog, pauseOnClose };
    sim?.setPaused(true);
    sound.update(sim?.flight.speed ?? 50, true);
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
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) {
        const r = dialog.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          closeSheet();
      }
    });
    dialog.addEventListener("close", () => {
      // Replacing one sheet queues its close event after the next sheet opens.
      if (session?.dialog === dialog && !dialog.open) closeSheet();
    });
  });
  return {
    openSheet,
    closeSheet,
    currentSheet: () => session?.dialog,
    /** Keeps the flight paused after the open sheet closes. */
    stayPaused() {
      if (session) session.pauseOnClose = true;
    },
  };
}
