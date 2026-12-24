import { fleet, isAircraftId, isJet, type AircraftId } from "../fleet";
import { $ } from "./dom";

const storageKey = "chris-home.aircraft";

function savedAircraft(): AircraftId {
  try {
    const saved = localStorage.getItem(storageKey);
    if (isAircraftId(saved)) return saved;
  } catch {
    /* The hangar also works without local storage. */
  }
  return "survey";
}

function aircraftCard(id: AircraftId) {
  const model = fleet[id];
  const card = document.createElement("button");
  card.type = "button";
  card.dataset.aircraft = id;
  const preview = document.createElement("img");
  preview.src = `${import.meta.env.BASE_URL}images/aircraft-${id}.webp`;
  preview.alt = "";
  preview.loading = "lazy";
  preview.width = 560;
  preview.height = 340;
  const caption = document.createElement("span");
  const name = document.createElement("strong");
  name.textContent = model.name;
  const description = document.createElement("small");
  description.textContent = model.description;
  caption.append(name, description);
  if (isJet(id)) {
    const flower = $("water")
      .querySelector("svg")!
      .cloneNode(true) as SVGSVGElement;
    flower.querySelector("use")!.setAttribute("href", "./icons.svg#flower");
    name.prepend(flower);
  }
  card.append(preview, caption);
  return card;
}

/** Fills the hangar with a card for each aircraft. A click on a card calls `pick`, and `choose` records
 * the aircraft once the flight has taken it. The flight knows which aircraft is flying; `saved` is only
 * the one to start with. */
export function createHangar(pick: (id: AircraftId) => void) {
  const saved = savedAircraft();
  const options = $("hangar-options");
  const cards = (Object.keys(fleet) as AircraftId[]).map(aircraftCard);
  function press(id: AircraftId) {
    for (const card of cards)
      card.setAttribute("aria-pressed", String(card.dataset.aircraft === id));
  }
  press(saved);
  options.append(...cards);
  options.addEventListener("click", (event) => {
    const card = (event.target as HTMLElement).closest("button");
    const id = card?.dataset.aircraft;
    if (isAircraftId(id)) pick(id);
  });

  function choose(id: AircraftId) {
    try {
      localStorage.setItem(storageKey, id);
    } catch {
      /* Session selection remains active. */
    }
    press(id);
    showAircraft(id);
  }
  return { saved, choose };
}

/** Names the aircraft that is flying, and puts the page in its terms. */
export function showAircraft(id: AircraftId) {
  const jet = isJet(id);
  $("experience").classList.toggle("kestrel", jet);
  $("scene").setAttribute(
    "aria-label",
    `${fleet[id].name} over an alpine inlet`,
  );
  $("water")
    .querySelector("use")!
    .setAttribute("href", jet ? "./icons.svg#flower" : "./icons.svg#drop");
  describeRelease(id);
}

/** Fills in the words that depend on what the aircraft drops: the Kestrel plants flowers, and the
 * floatplanes release water. */
export function describeRelease(id: AircraftId) {
  const jet = isJet(id);
  $("touch-water").setAttribute(
    "aria-label",
    jet ? "Bloom, hold to drop flowers" : "Spray, hold to release water",
  );
  $("touch-water").textContent = jet ? "Bloom" : "Spray";
  $("release-key").textContent = jet ? "flowers" : "water";
  $("watershed-intro").textContent = jet
    ? "Follow your flight path to find the wildflowers and lilies you planted on this visit."
    : "Water the hillside and you can watch the runoff make its way down to the inlet.";
  $("rain-invitation").textContent = jet
    ? "Try a flower run"
    : "Try a rain run";
  $("rain-heading").textContent = jet ? "The flower run" : "The rain run";
  $("rain-brief-close").setAttribute(
    "aria-label",
    jet ? "Close flower run" : "Close rain run",
  );
  $("run-goal").textContent = jet
    ? "See if you can bring all three groves into bloom."
    : "See if you can water all three groves from the plane.";
  $("run-drop").replaceChildren(
    Object.assign(document.createElement("span"), {
      textContent: jet ? "Drop flowers" : "Release water",
    }),
    jet
      ? " Hold Space or Bloom. Flowers count when they take root in the grove."
      : " Hold Space or Spray. Drops count when they hit the grove.",
  );
  $("start-run").textContent = jet
    ? "Start the flower run"
    : "Start the rain run";
  $("rain-progress").setAttribute(
    "aria-label",
    jet ? "Grove in bloom" : "Grove watered",
  );
}
