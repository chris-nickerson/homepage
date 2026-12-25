import { expect, test } from "@playwright/test";
import { placeContent, profile } from "../src/page/profile";
import type { PlaceId } from "../src/simulation/inlet/places";
import {
  collectErrors,
  expectAircraftInFrame,
  flyFor,
  expectNoHorizontalScroll,
  onAircraft,
  onPage,
  ready,
  stats,
  visit,
} from "./support";

const places = Object.entries(placeContent) as [
  PlaceId,
  (typeof placeContent)[PlaceId],
][];

for (const [width, height] of [
  [1440, 900],
  [390, 844],
  [320, 568],
  [844, 390],
]) {
  const phone = width < 600;
  // One viewport also checks that reduced motion keeps the flight paused behind every sheet.
  const still = width === 320;
  test.describe(`stories at ${width}×${height}`, () => {
    test.use({
      viewport: { width, height },
      hasTouch: phone,
      isMobile: phone,
      reducedMotion: still ? "reduce" : "no-preference",
    });

    test("story navigation leaves room for the keyboard focus ring", async ({
      page,
    }) => {
      await page.goto("./?fallback");
      await page.getByRole("button", { name: "Get to know me" }).press("Enter");
      await page.locator('[data-story="memory"]').first().press("Enter");
      const story = page.locator("#story");
      const back = story.getByRole("button", { name: "All stories" });
      const close = story.getByRole("button", { name: "Close story" });
      await expect(back).toBeFocused();
      await expect(back).toBeInViewport({ ratio: 1 });
      await expect(close).toBeInViewport({ ratio: 1 });
      const [left, right] = await story
        .locator(".sheet-tools button")
        .evaluateAll((buttons) =>
          buttons.map((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            const style = getComputedStyle(button);
            const ring =
              parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
            return { x, width, height, center: y + height / 2, ring };
          }),
        );
      expect(Math.min(left.height, right.height)).toBeGreaterThanOrEqual(44);
      expect(Math.abs(left.center - right.center)).toBeLessThan(1);
      const gap = right.x - left.x - left.width;
      expect(gap).toBeGreaterThanOrEqual(12);
      expect(gap).toBeGreaterThan(left.ring);
      await back.press("Enter");
      await expect(story).toBeHidden();
      await expect(page.locator("#places")).toBeVisible();
    });

    test("each story reads from the top, pauses the flight and returns focus", async ({
      page,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./");
      await ready(page);
      await expect(page.locator("#title")).toHaveText("Chris.");
      await expect(page).toHaveTitle("Chris Nickerson");
      await expectNoHorizontalScroll(page);
      const introduction = page.getByRole("button", {
        name: "Get to know me",
        exact: true,
      });
      await introduction.focus();
      await page.keyboard.press("Enter");
      await expect(page.locator("#places")).toBeVisible();
      for (const [id, { name, story, summary }] of places) {
        const card = page
          .locator("#places article")
          .filter({ has: page.locator(`[data-visit="${id}"]`) });
        await expect(card.locator("p, h3")).toHaveText([name, story, summary]);
        await expect(card.locator(".place-print use")).toHaveAttribute(
          "href",
          `./places.svg#${id}`,
        );
        await expect(card.getByRole("button")).toHaveText([
          "Fly in",
          "Read now",
        ]);
      }

      for (const [id, content] of places) {
        if (id !== "memory")
          await page
            .getByRole("button", { name: "Meet Chris", exact: true })
            .click();
        await page.locator(`[data-story="${id}"]`).first().click();
        const story = page.locator("#story");
        await expect(page.locator("#story-kicker")).toHaveText(content.name);
        await expect(page.locator("#story-heading")).toHaveText(
          `${content.story}.`,
        );
        await expect(page.locator("#story-visit")).toHaveText(
          `Fly to ${content.name.toLowerCase()}`,
        );
        const print = story.locator("#story-print use");
        await expect(print).toHaveAttribute("href", `./places.svg#${id}`);
        await expect
          .poll(() =>
            print.evaluate((use: SVGUseElement) => use.getBBox().width),
          )
          .toBeGreaterThan(0);
        await expect(story).toHaveJSProperty("scrollTop", 0);
        if (id === "memory") {
          const { beforeLink, link, afterLink } = profile.bio;
          await expect(page.locator("#story-body .bio")).toHaveText(
            beforeLink + link.label + afterLink,
          );
          const writer = story.getByRole("link", {
            name: "Writer",
            exact: true,
          });
          await expect(writer).toHaveAttribute("href", "https://writer.com/");
          await expect(writer).toHaveAttribute("target", "_blank");
          await expect(page.locator("#story-body .personal-copy p")).toHaveText(
            profile.aboutMe.split(/\n\s*\n/),
          );
        }
        if (id === "workshop") {
          await expect(
            page.getByRole("heading", { name: "GhostHost", exact: true }),
          ).toBeVisible();
          // The screenshot shows, and has at least as many pixels as it is drawn across.
          await expect(page.locator("#story-body img")).toBeVisible();
          await expect
            .poll(() =>
              page
                .locator("#story-body img")
                .evaluate(
                  (img: HTMLImageElement) =>
                    img.complete && img.naturalWidth >= img.clientWidth,
                ),
            )
            .toBe(true);
        }
        if (id === "dock") {
          await expect(page.locator("#story-body > p")).toHaveText(
            profile.personalNotes.split(/\n\s*\n/),
          );
          const photos = story.getByRole("region", { name: "Travel photos" });
          await expect(photos.locator("figcaption")).toHaveText([
            "Japan",
            "Alaska",
          ]);
          const images = photos.locator("img");
          await expect(images).toHaveCount(2);
          for (const photo of await images.all()) {
            await photo.scrollIntoViewIfNeeded();
            await photo.evaluate((img: HTMLImageElement) => img.decode());
          }
          const japan = photos.getByRole("button", {
            name: "Enlarge Japan photo",
          });
          const thumbnail = (await japan.boundingBox())!;
          await japan.press("Enter");
          const viewer = page.getByRole("dialog", {
            name: "Japan",
            exact: true,
          });
          const enlargedPhoto = viewer.getByRole("img");
          await expect(enlargedPhoto).toHaveAttribute(
            "src",
            /trip-japan\.webp$/,
          );
          await enlargedPhoto.evaluate((img: HTMLImageElement) => img.decode());
          expect((await enlargedPhoto.boundingBox())!.width).toBeGreaterThan(
            thumbnail.width,
          );
          await expect(
            viewer.getByRole("button", { name: "Close photo" }),
          ).toBeFocused();
          await page.keyboard.press("Escape");
          await expect(viewer).toBeHidden();
          await expect(japan).toBeFocused();
          const alaska = photos.getByRole("button", {
            name: "Enlarge Alaska photo",
          });
          await alaska.click();
          const alaskaViewer = page.getByRole("dialog", {
            name: "Alaska",
            exact: true,
          });
          await expect(alaskaViewer.getByRole("img")).toHaveAttribute(
            "src",
            /trip-alaska\.webp$/,
          );
          await page.mouse.click(1, 1);
          await expect(alaskaViewer).toBeHidden();
          await expect(alaska).toBeFocused();
          await expect(story).toBeVisible();
          expect(
            await page
              .locator("#story-body a")
              .evaluateAll((anchors) =>
                anchors.map((a) => (a as HTMLAnchorElement).href),
              ),
          ).toEqual(profile.links.map(({ url }) => new URL(url).href));
        }
        await story.evaluate((sheet) => (sheet.scrollTop = sheet.scrollHeight));
        await expect(story.locator(".close")).toBeInViewport({ ratio: 1 });
        await expect(page.locator("#pause")).toHaveAccessibleName(
          "Resume simulation",
        );
        await page.keyboard.press("Escape");
        if (id === "memory") await expect(introduction).toBeFocused();
        await expect(page.locator("#pause")).toHaveAccessibleName(
          still ? "Resume simulation" : "Pause simulation",
        );
      }

      await page
        .getByRole("button", { name: "How this world works", exact: true })
        .click();
      await page.getByRole("button", { name: /Try a rain run/ }).click();
      await expect(page.locator("#rain-brief")).toBeVisible();
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Go flying", exact: true })
        .click();
      expect((await stats(page)).assisted).toBe(false);
      expect(errors).toEqual([]);
    });
  });
}

test("a story's button flies to the place it is about", async ({ page }) => {
  await page.goto("./");
  await ready(page);
  await page.getByRole("button", { name: "Meet Chris", exact: true }).click();
  await page.locator('[data-story="memory"]').click();
  await page.getByRole("button", { name: "All stories" }).click();
  await page.locator('[data-story="dock"]').click();
  await page.locator("#story-visit").click();
  await expect
    .poll(async () => (await stats(page)).arrival?.place)
    .toBe("dock");
});

for (const [width, height] of [
  [1440, 900],
  [390, 844],
]) {
  const phone = width < 600;
  test.describe(`arrivals at ${width}×${height}`, () => {
    test.use({ viewport: { width, height }, hasTouch: phone, isMobile: phone });

    test("each fly-in lands in frame and opens its story", async ({
      page,
      browserName,
    }) => {
      const errors = collectErrors(page);
      await page.goto("./");
      await ready(page);
      for (const [id, content] of places) {
        await visit(page, id);
        await page.waitForFunction(
          (id) => window.__AFTER_RAIN__!.stats().arrival?.place === id,
          id,
        );
        await flyFor(page, 0.65);
        expectAircraftInFrame(await stats(page));
        await expect(page.locator("#place-panel")).toBeVisible({
          timeout: 8000,
        });
        await expect(page.locator("#place-name")).toHaveText(content.name);
        await expect(page.locator("#place-story")).toHaveText(content.story);
        await expect(page.locator("#place-copy")).toHaveText(content.copy);
        await expect(page.locator("#place-read")).toHaveText(content.action);
        await expect(
          page.getByRole("button", { name: "Back to the sky", exact: true }),
        ).toHaveCount(1);
        await expect(page.locator("#autopilot")).toBeHidden();
        const postcard = (await page
          .locator("#postcard-camera")
          .boundingBox())!;
        const night = (await page.locator("#night-flight").boundingBox())!;
        expect(night.x - (postcard.x + postcard.width)).toBeGreaterThanOrEqual(
          8,
        );
        const actions = (await page
          .locator("#place-panel > div")
          .boundingBox())!;
        const toolbar = (await page.locator(".bottom-bar").boundingBox())!;
        expect(actions.y + actions.height).toBeLessThan(toolbar.y);
        const landed = await stats(page);
        expect(landed.onWater).toBe(true);
        expect(landed.position[1]).toBeLessThan(8);

        // The wing comes closer to the words as the camera settles.
        await flyFor(page, 3);
        const settled = await stats(page);
        const words = await page.locator("#place-panel").evaluate((panel) => {
          const boxes = Array.from(panel.children, (child) => {
            const range = document.createRange();
            range.selectNodeContents(child);
            return range.getBoundingClientRect();
          });
          return {
            right: Math.max(...boxes.map((box) => box.right)),
            top: Math.min(...boxes.map((box) => box.top)),
          };
        });
        for (const side of [-22, 22]) {
          const wingtip = onAircraft(settled, side, 4.55, -1.9);
          const { x, y, visible } = onPage(page, settled, wingtip);
          expect(
            visible && (x > words.right || y < words.top),
            `${id}: a wingtip at ${x}, ${y} is in view, clear of the words, which reach ${words.right} and start at ${words.top}`,
          ).toBe(true);
        }

        await page.locator("#place-read").click();
        await expect(page.locator("#story")).toBeVisible();
        if (phone && id === "workshop") {
          // Turning on reduced motion while a story is open keeps the flight paused when it closes.
          // Close only after the page has seen the change, so that it arrives behind the sheet.
          await page.evaluate(() =>
            matchMedia("(prefers-reduced-motion: reduce)").addEventListener(
              "change",
              () => Object.assign(window, { motionChanged: true }),
              { once: true },
            ),
          );
          await page.emulateMedia({ reducedMotion: "reduce" });
          await page.waitForFunction(() => "motionChanged" in window);
          await expect(page.locator("#story")).toBeVisible();
          await page.keyboard.press("Escape");
          // Safari does not focus a button when it is clicked, so there it has no focus to return.
          if (browserName === "chromium")
            await expect(page.locator("#place-read")).toBeFocused();
          await expect(page.locator("#pause")).toHaveAccessibleName(
            "Resume simulation",
          );
        } else await page.keyboard.press("Escape");
      }
      expect(errors).toEqual([]);
    });
  });
}
