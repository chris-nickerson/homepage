// Renders the hangar's aircraft previews into public/images. Run from the repository root.
import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { createServer } from "vite";
import { fleet, type AircraftId } from "../src/flight/fleet";

const server = await createServer({ server: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({ channel: "chromium" });
try {
  await server.listen();
  const base = server.resolvedUrls!.local[0];
  const page = await browser.newPage();
  // An empty page on the dev server, so the scene module and its imports resolve through Vite.
  await page.route(`${base}hangar`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html>" }),
  );
  await page.goto(`${base}hangar`);
  for (const id of Object.keys(fleet) as AircraftId[]) {
    const dataURL = await page.evaluate(async (id) => {
      const scene = "/scripts/hangar-scene.ts";
      const { renderPreview } = (await import(
        /* @vite-ignore */ scene
      )) as typeof import("./hangar-scene");
      return renderPreview(id);
    }, id);
    const file = `public/images/aircraft-${id}.webp`;
    await writeFile(file, Buffer.from(dataURL.split(",")[1], "base64"));
    console.log("wrote", file);
  }
} finally {
  await browser.close();
  await server.close();
}
