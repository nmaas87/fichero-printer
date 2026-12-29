import { BYTES_PER_ROW, PRINTHEAD_PX } from "./constants";
import type { EncodedImage, PrintDirection } from "./types";

export class ImageEncoder {
  static encodeCanvas(
    canvas: HTMLCanvasElement,
    direction: PrintDirection,
    startOffsetDots: number = 0,
  ): EncodedImage {
    let source = canvas;

    if (direction === "left") {
      source = ImageEncoder.rotateCW90(canvas);
    }

    const rowsData = ImageEncoder.canvasToRaster(source);

    return {
      cols: BYTES_PER_ROW,
      rows: source.height,
      rowsData: ImageEncoder.shiftUp(rowsData, source.height, startOffsetDots),
    };
  }

  /**
   * A form feed leaves the head past the label gap, so raster row 0 never
   * prints at the label's leading edge. Dropping leading rows and blank
   * padding the tail moves the whole print toward the gap by that much, and
   * keeps it off the next label. See the Label placement section of
   * docs/PROTOCOL.md for the measured values.
   */
  private static shiftUp(rowsData: Uint8Array, rows: number, startOffsetDots: number): Uint8Array {
    if (startOffsetDots <= 0) {
      return rowsData;
    }

    const out = new Uint8Array(rowsData.length);
    out.set(rowsData.subarray(Math.min(startOffsetDots, rows) * BYTES_PER_ROW));

    return out;
  }

  /**
   * Raster columns are the head's dots across the paper. A canvas wider than
   * the head is printed from its middle, because the head stands in the middle
   * of the paper path: 1 mm of a 14 mm refill stays white on each long edge.
   * Without this the dots a wide canvas is missing would all come off one edge.
   */
  private static crossAxisStart(width: number): number {
    return Math.max(0, Math.floor((width - PRINTHEAD_PX) / 2));
  }

  private static rotateCW90(canvas: HTMLCanvasElement): HTMLCanvasElement {
    const rotated = document.createElement("canvas");
    rotated.width = canvas.height;
    rotated.height = canvas.width;
    const ctx = rotated.getContext("2d")!;
    ctx.translate(rotated.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(canvas, 0, 0);
    return rotated;
  }

  private static canvasToRaster(canvas: HTMLCanvasElement): Uint8Array {
    const ctx = canvas.getContext("2d")!;
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const px = data.data;
    const rows = canvas.height;
    const out = new Uint8Array(rows * BYTES_PER_ROW);
    const xStart = ImageEncoder.crossAxisStart(canvas.width);

    for (let y = 0; y < rows; y++) {
      for (let byteIdx = 0; byteIdx < BYTES_PER_ROW; byteIdx++) {
        let byte = 0;
        for (let bit = 0; bit < 8; bit++) {
          const x = xStart + byteIdx * 8 + bit;
          if (x < canvas.width) {
            const i = (y * canvas.width + x) * 4;
            if (px[i] === 0) {
              byte |= 0x80 >> bit;
            }
          }
        }
        out[y * BYTES_PER_ROW + byteIdx] = byte;
      }
    }

    return out;
  }
}
