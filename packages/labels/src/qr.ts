import qrcode from "qrcode-generator";

/** A QR code's dark modules, row by row, without the quiet zone. ECC level M (DESIGN.md). */
export interface QrMatrix {
  count: number;
  dark: boolean[][];
}

export function qrMatrix(link: string): QrMatrix {
  const qr = qrcode(0, "M");
  qr.addData(link, "Byte");
  qr.make();
  const count = qr.getModuleCount();
  const dark = Array.from({ length: count }, (_, row) =>
    Array.from({ length: count }, (_, col) => qr.isDark(row, col)),
  );
  return { count, dark };
}

/** Each row's dark runs as `[row, firstColumn, length]`: one rectangle each. */
export function qrRuns(matrix: QrMatrix): Array<[number, number, number]> {
  const runs: Array<[number, number, number]> = [];
  matrix.dark.forEach((cells, row) => {
    let start = -1;
    cells.forEach((dark, col) => {
      if (dark && start < 0) start = col;
      if (!dark && start >= 0) {
        runs.push([row, start, col - start]);
        start = -1;
      }
    });
    if (start >= 0) runs.push([row, start, cells.length - start]);
  });
  return runs;
}
