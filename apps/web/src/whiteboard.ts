import { MAX_IMAGE_BYTES } from "@autograder/shared";

// What a student has put on the whiteboard, as data. Positions are in board units, so a
// drawing looks the same on any screen and in the image that is sent for grading.

export const BOARD_WIDTH = 1000;
export const BOARD_HEIGHT = 700;

export type Point = { readonly x: number; readonly y: number };

export type Mark =
  | { readonly kind: "pen" | "eraser"; readonly points: readonly Point[] }
  | { readonly kind: "text"; readonly at: Point; readonly text: string };

const INK = "#1c2440";
const PEN_WIDTH = 4;
const ERASER_WIDTH = 34;
const TEXT_SIZE = 34;

/** True when there is nothing to grade. Erasing alone leaves the board blank. */
export function isBlank(marks: readonly Mark[]): boolean {
  return !marks.some((mark) => mark.kind === "pen" || mark.kind === "text");
}

/** Draws one mark. `scale` is canvas pixels per board unit. */
export function drawMark(ctx: CanvasRenderingContext2D, mark: Mark, scale: number): void {
  if (mark.kind === "text") {
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = INK;
    ctx.font = `${TEXT_SIZE * scale}px "Fredoka Variable", sans-serif`;
    ctx.textBaseline = "top";
    ctx.fillText(mark.text, mark.at.x * scale, mark.at.y * scale);
    return;
  }
  const first = mark.points[0];
  if (first === undefined) return;
  // The eraser removes ink instead of painting over it, so the dot grid behind stays.
  ctx.globalCompositeOperation = "source-over";
  ctx.lineWidth = PEN_WIDTH * scale;
  if (mark.kind === "eraser") {
    ctx.globalCompositeOperation = "destination-out";
    ctx.lineWidth = ERASER_WIDTH * scale;
  }
  ctx.strokeStyle = INK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(first.x * scale, first.y * scale);
  for (const point of mark.points) ctx.lineTo(point.x * scale, point.y * scale);
  // A single tap still leaves a dot.
  if (mark.points.length === 1) ctx.lineTo(first.x * scale + 0.01, first.y * scale);
  ctx.stroke();
}

export function drawAll(
  ctx: CanvasRenderingContext2D,
  marks: readonly Mark[],
  scale: number,
): void {
  ctx.clearRect(0, 0, BOARD_WIDTH * scale, BOARD_HEIGHT * scale);
  for (const mark of marks) drawMark(ctx, mark, scale);
}

function render(marks: readonly Mark[], scale: number): string | undefined {
  const ink = document.createElement("canvas");
  ink.width = BOARD_WIDTH * scale;
  ink.height = BOARD_HEIGHT * scale;
  const inkCtx = ink.getContext("2d");
  const page = document.createElement("canvas");
  page.width = ink.width;
  page.height = ink.height;
  const pageCtx = page.getContext("2d");
  if (inkCtx === null || pageCtx === null) return undefined;
  drawAll(inkCtx, marks, scale);
  // The grader gets ink on plain white, with no dot grid.
  pageCtx.fillStyle = "#ffffff";
  pageCtx.fillRect(0, 0, page.width, page.height);
  pageCtx.drawImage(ink, 0, 0);
  return page.toDataURL("image/png").split(",")[1];
}

/**
 * The board as a base64 PNG small enough for the API. A very busy board is drawn smaller
 * until it fits. Undefined only if the browser cannot make the image at all.
 */
export function toPng(marks: readonly Mark[]): string | undefined {
  for (const scale of [1, 0.75, 0.5, 0.35]) {
    const png = render(marks, scale);
    if (png === undefined) return undefined;
    // Base64 is 4 characters for every 3 bytes.
    if (png.length * 0.75 <= MAX_IMAGE_BYTES) return png;
  }
  return undefined;
}
