import "./postcard.css";

interface FlightCaption {
  aircraft: string;
  altitude: number;
  night: boolean;
}

const paper = "#f8f1de";
const pine = "#153e36";
const vermilion = "#b74a31";

function drawSeal(ctx: CanvasRenderingContext2D, night: boolean) {
  ctx.save();
  ctx.strokeStyle = pine;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(0, 0, 76, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 67, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = vermilion;
  ctx.beginPath();
  ctx.arc(-24, -27, 19, 0, Math.PI * 2);
  ctx.fill();
  if (night) {
    ctx.fillStyle = paper;
    ctx.beginPath();
    ctx.arc(-16, -34, 17, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = pine;
  ctx.fill(
    new Path2D("M-70 20 -40 -4 -24 6 17 -45 34 -15 42 -23 70 14V21H-70Z"),
  );
  ctx.fillStyle = paper;
  ctx.fill(new Path2D("M-9 0 17 -34 28 -11 16 -17 10 -7 9 -16Z"));
  ctx.lineWidth = 7;
  for (const y of [31, 46, 61]) {
    ctx.beginPath();
    ctx.moveTo(-70, y);
    ctx.bezierCurveTo(-22, y - 12, 10, y + 12, 70, y - 2);
    ctx.stroke();
  }
  ctx.restore();
}

function drawPrint(
  print: HTMLCanvasElement,
  frame: HTMLCanvasElement,
  flight: FlightCaption,
) {
  const portrait = frame.height > frame.width;
  const width = portrait ? 1000 : 1600;
  const border = 40;
  const photoWidth = width - 2 * border;
  const photoHeight = (photoWidth * frame.height) / frame.width;
  const height = border + photoHeight + (portrait ? 285 : 220);
  const scale = Math.min(
    Math.max(1600 / width, frame.width / photoWidth),
    3000 / Math.max(width, height),
  );
  print.width = Math.round(width * scale);
  print.height = Math.round(height * scale);
  const ctx = print.getContext("2d");
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.scale(scale, scale);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(frame, border, border, photoWidth, photoHeight);
  ctx.translate(0, border + photoHeight);
  ctx.fillStyle = pine;
  ctx.font = "italic 124px Georgia, 'Times New Roman', serif";
  ctx.fillText("After Rain", border, 122, 710);
  ctx.fillStyle = vermilion;
  ctx.font = "bold 35px 'Courier New', monospace";
  ctx.fillText("chrisnickerson.dev", border + 8, 177);
  ctx.fillStyle = pine;
  const light = flight.night ? "Night flight" : "Twilight";
  const altitude = Math.round(flight.altitude);
  const conditions = `${light}  ·  ${altitude} m`;
  if (portrait) {
    ctx.font = "46px Georgia, 'Times New Roman', serif";
    ctx.fillText(
      `${flight.aircraft}  ·  ${conditions}`,
      border + 6,
      240,
      photoWidth,
    );
  } else {
    ctx.textAlign = "right";
    ctx.font = "bold 39px Arial, sans-serif";
    ctx.letterSpacing = "4px";
    ctx.fillText(flight.aircraft.toUpperCase(), 1365, 99, 570);
    ctx.letterSpacing = "0px";
    ctx.font = "italic 46px Georgia, 'Times New Roman', serif";
    ctx.fillText(conditions, 1365, 157);
  }
  ctx.translate(width - 120, 110);
  drawSeal(ctx, flight.night);
  print.setAttribute(
    "aria-label",
    `After Rain. ${flight.aircraft} over the inlet. ${light} at ${altitude} metres.`,
  );
}

export function createPostcard() {
  const dialog = document.querySelector<HTMLDialogElement>("#postcard")!;
  const print = document.querySelector<HTMLCanvasElement>("#postcard-print")!;
  const save = document.querySelector<HTMLAnchorElement>("#postcard-save")!;
  const message = document.getElementById("postcard-message")!;
  let captureId = 0;

  function clearPrint() {
    captureId++;
    if (save.href) URL.revokeObjectURL(save.href);
    save.removeAttribute("href");
    print.width = print.height = 0;
    message.textContent = "";
  }
  dialog.addEventListener("close", () => {
    if (!dialog.open) clearPrint();
  });

  /** Call in the same task as the render. WebGL clears the drawing buffer after presentation. */
  function capture(frame: HTMLCanvasElement, flight: FlightCaption) {
    clearPrint();
    const id = captureId;
    print.hidden = false;
    save.hidden = false;
    try {
      drawPrint(print, frame, flight);
      print.toBlob(
        (blob) => {
          if (id !== captureId) return;
          if (blob) save.href = URL.createObjectURL(blob);
          else {
            save.hidden = true;
            message.textContent = "Can’t save this postcard. Try another shot.";
          }
        },
        "image/jpeg",
        0.95,
      );
    } catch {
      print.hidden = save.hidden = true;
      message.textContent = "Can’t capture this view. Try another shot.";
    }
  }
  return { capture };
}
