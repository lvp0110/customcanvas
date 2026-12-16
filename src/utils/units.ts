/** Screen CSS pixel density used for mm ↔ px conversion (96 DPI). */
export const DPI = 96;
export const MM_PER_INCH = 25.4;
export const PX_PER_MM = DPI / MM_PER_INCH;

export function mmToPx(mm: number): number {
  return mm * PX_PER_MM;
}

export function pxToMm(px: number): number {
  return px / PX_PER_MM;
}

export function roundMm(mm: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(mm * f) / f;
}

export function formatMm(mm: number, digits = 1): string {
  const v = roundMm(mm, digits);
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}

export function formatSizeMm(widthPx: number, heightPx: number): string {
  return `${formatMm(pxToMm(widthPx))} × ${formatMm(pxToMm(heightPx))} мм`;
}

export function formatLengthMm(lengthPx: number): string {
  return `${formatMm(pxToMm(lengthPx))} мм`;
}

/** Area in m² from mm dimensions. Circles use diameter. */
export function areaMmToM2(
  widthMm: number,
  heightMm: number,
  circle = false,
): number {
  if (widthMm <= 0 || heightMm <= 0) return 0;
  const mm2 = circle
    ? Math.PI * (widthMm / 2) ** 2
    : widthMm * heightMm;
  return mm2 / 1_000_000;
}

export function formatAreaM2(areaM2: number, digits = 2): string {
  const f = 10 ** digits;
  const v = Math.round(areaM2 * f) / f;
  return Number.isInteger(v) ? String(v) : v.toFixed(digits);
}
