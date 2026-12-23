import { profile } from "./profile";
import type { PlaceId } from "../simulation/inlet/places";

export const placeContent: Record<
  PlaceId,
  {
    title: string;
    subtitle: string;
    copy: string;
    action: string;
  }
> = {
  memory: {
    title: "The field station",
    subtitle: "A little about me",
    copy: "I grew up in the northeast, studied aerospace, and now work on AI agents.",
    action: "Read about me",
  },
  workshop: {
    title: "The workshop",
    subtitle: "A few things I’ve built",
    copy: "Some of what I’ve built at Writer and on my own time.",
    action: "Explore my work",
  },
  dock: {
    title: "The quiet dock",
    subtitle: "Away from the keyboard",
    copy: "A bit about my hobbies and some trips Taylor and I have taken.",
    action: "Read more",
  },
};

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
  const icon = document.querySelector<HTMLTemplateElement>(
    "#outbound-link-icon",
  )!;
  host.replaceChildren();
  for (const { label, url } of profile.links) {
    const row = outboundLink(url);
    const title = document.createElement("span");
    title.textContent = label;
    row.append(title, icon.content.cloneNode(true));
    host.append(row);
  }
}
function bindTripPhotoViewer() {
  const viewer =
    document.querySelector<HTMLDialogElement>("#trip-photo-viewer")!;
  const image = viewer.querySelector("img")!;
  const caption = viewer.querySelector("figcaption")!;
  let opener: HTMLButtonElement | null = null;

  document.getElementById("story-body")!.addEventListener("click", (event) => {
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
  viewer.addEventListener("click", (event) => {
    if (event.target === viewer) viewer.close();
  });
  viewer.addEventListener("close", () => {
    if (viewer.open) return;
    opener?.focus({ preventScroll: true });
    opener = null;
  });
}
export function populateProfile() {
  const byline = document.querySelector<HTMLTemplateElement>("#sheet-byline")!;
  document
    .querySelectorAll(".sheet:not(#story) .sheet-tools")
    .forEach((toolbar) => toolbar.prepend(byline.content.cloneNode(true)));
  renderBio(document.getElementById("bio")!);
  renderParagraphs(document.getElementById("about-personal")!, profile.aboutMe);
  renderLinks(document.getElementById("contact-links")!);
  bindTripPhotoViewer();
}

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
  document.getElementById("story-kicker")!.textContent = content.title;
  document.getElementById("story-heading")!.textContent =
    `${content.subtitle}.`;
  const body = document.getElementById("story-body")!;
  body.replaceChildren();
  if (id === "memory") {
    const bio = document.createElement("p");
    bio.className = "bio";
    renderBio(bio);
    const copy = document.createElement("div");
    copy.className = "personal-copy";
    renderParagraphs(copy, profile.aboutMe);
    body.append(bio, copy);
  } else if (id === "workshop") {
    const template =
      document.querySelector<HTMLTemplateElement>("#workshop-stories")!;
    body.append(template.content.cloneNode(true));
  } else {
    renderParagraphs(body, profile.personalNotes);
    const photos = document.querySelector<HTMLTemplateElement>("#trip-photos")!;
    const links = document.createElement("div");
    links.className = "contact-links";
    renderLinks(links);
    body.append(photos.content.cloneNode(true), links);
  }
  document.getElementById("story-visit")!.textContent =
    `Fly to ${content.title.toLowerCase()}`;
}
