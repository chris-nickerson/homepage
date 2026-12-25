import { $, onBackdropPress } from "./dom";
import { placeContent, profile } from "./profile";
import type { PlaceId } from "../simulation/inlet/places";

/** One paragraph per blank-line-separated block, as plain text: markup in the profile shows literally. */
export function renderParagraphs(host: HTMLElement, value: string) {
  host.replaceChildren();
  for (const text of value.trim().split(/\n\s*\n/)) {
    const p = document.createElement("p");
    p.textContent = text.trim();
    host.append(p);
  }
}
function outboundLink(url: string) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noopener noreferrer";
  return link;
}
function renderBio(host: HTMLElement) {
  const { beforeLink, link, afterLink } = profile.bio;
  const writer = outboundLink(link.url);
  writer.textContent = link.label;
  host.replaceChildren(beforeLink, writer, afterLink);
}
function renderLinks(host: HTMLElement) {
  const icon = $<HTMLTemplateElement>("outbound-link-icon");
  host.replaceChildren();
  for (const { label, url } of profile.links) {
    const row = outboundLink(url);
    const title = document.createElement("span");
    title.textContent = label;
    row.append(title, icon.content.cloneNode(true));
    host.append(row);
  }
}
function renderPlaceCards(host: HTMLElement) {
  const template = $<HTMLTemplateElement>("place-card");
  for (const [id, content] of Object.entries(placeContent)) {
    const card = template.content.cloneNode(true) as DocumentFragment;
    card
      .querySelector(".place-print use")!
      .setAttribute("href", `./places.svg#${id}`);
    card.querySelector(".sheet-kicker")!.textContent = content.name;
    card.querySelector("h3")!.textContent = content.story;
    card.querySelector(".place-summary")!.textContent = content.summary;
    card.querySelector<HTMLElement>("[data-visit]")!.dataset.visit = id;
    card.querySelector<HTMLElement>("[data-story]")!.dataset.story = id;
    host.append(card);
  }
}
function bindTripPhotoViewer() {
  const viewer = $<HTMLDialogElement>("trip-photo-viewer");
  const image = viewer.querySelector("img")!;
  const caption = viewer.querySelector("figcaption")!;
  let opener: HTMLButtonElement | null = null;

  $("story-body").addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      'button[aria-controls="trip-photo-viewer"]',
    );
    if (!button || viewer.open) return;

    const thumbnail = button.querySelector("img")!;
    image.src = thumbnail.currentSrc || thumbnail.src;
    image.alt = thumbnail.alt;
    caption.textContent = button
      .closest("figure")!
      .querySelector("figcaption")!.textContent;
    opener = button;
    viewer.showModal();
  });
  viewer
    .querySelector(".close")!
    .addEventListener("click", () => viewer.close());
  onBackdropPress(viewer, () => viewer.close());
  viewer.addEventListener("close", () => {
    if (viewer.open) return;
    opener?.focus({ preventScroll: true });
    opener = null;
  });
}
export function populateProfile() {
  const byline = $<HTMLTemplateElement>("sheet-byline");
  document
    .querySelectorAll(".sheet:not(#story) .sheet-tools")
    .forEach((toolbar) => toolbar.prepend(byline.content.cloneNode(true)));
  renderBio($("bio"));
  renderParagraphs($("about-personal"), profile.aboutMe);
  renderLinks($("contact-links"));
  renderPlaceCards($("place-list"));
  bindTripPhotoViewer();
}

/** What each story holds. */
const storyBodies: Record<PlaceId, (body: HTMLElement) => void> = {
  memory(body) {
    const bio = document.createElement("p");
    bio.className = "bio";
    renderBio(bio);
    const copy = document.createElement("div");
    copy.className = "personal-copy";
    renderParagraphs(copy, profile.aboutMe);
    body.append(bio, copy);
  },
  workshop(body) {
    const template = $<HTMLTemplateElement>("workshop-stories");
    body.append(template.content.cloneNode(true));
  },
  dock(body) {
    renderParagraphs(body, profile.personalNotes);
    const photos = $<HTMLTemplateElement>("trip-photos");
    const links = document.createElement("div");
    links.className = "contact-links";
    renderLinks(links);
    body.append(photos.content.cloneNode(true), links);
  },
};

export function renderStory(id: PlaceId) {
  const content = placeContent[id];
  document
    .querySelectorAll<SVGUseElement>("#story-print use")
    .forEach((print) =>
      print.toggleAttribute(
        "hidden",
        print.href.baseVal !== `./places.svg#${id}`,
      ),
    );
  $("story-kicker").textContent = content.name;
  $("story-heading").textContent = `${content.story}.`;
  const body = $("story-body");
  body.replaceChildren();
  storyBodies[id](body);
  $("story-visit").dataset.visit = id;
  $("story-visit").textContent = `Fly to ${content.name.toLowerCase()}`;
}
