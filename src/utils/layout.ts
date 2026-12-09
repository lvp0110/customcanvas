import type { CanvasObject, Layer, Point } from '../types';
import { getObjectBounds } from './draw';
import { mmToPx, pxToMm, roundMm } from './units';

export const CANVAS_PAD_PX = 48;

export function canvasPaddingPx(): number {
  return CANVAS_PAD_PX;
}

export function contentBounds(layers: Layer[]): {
  x: number;
  y: number;
  w: number;
  h: number;
} | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let found = false;

  for (const layer of layers) {
    for (const obj of layer.objects) {
      if (obj.type === 'path' && obj.erase) continue;
      const b = getObjectBounds(obj);
      if (!Number.isFinite(b.w) || !Number.isFinite(b.h)) continue;
      found = true;
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + Math.max(b.w, 1));
      maxY = Math.max(maxY, b.y + Math.max(b.h, 1));
    }
  }

  if (!found) return null;
  return { x: minX, y: minY, w: Math.max(1, maxX - minX), h: Math.max(1, maxY - minY) };
}

function scalePoint(p: Point, ox: number, oy: number, scale: number, tx: number, ty: number): Point {
  return {
    x: tx + (p.x - ox) * scale,
    y: ty + (p.y - oy) * scale,
  };
}

function scaleObject(
  obj: CanvasObject,
  ox: number,
  oy: number,
  scale: number,
  tx: number,
  ty: number,
): CanvasObject {
  switch (obj.type) {
    case 'path':
    case 'polygon':
      return {
        ...obj,
        points: obj.points.map((p) => scalePoint(p, ox, oy, scale, tx, ty)),
      };
    case 'line':
    case 'arrow':
      return {
        ...obj,
        x1: tx + (obj.x1 - ox) * scale,
        y1: ty + (obj.y1 - oy) * scale,
        x2: tx + (obj.x2 - ox) * scale,
        y2: ty + (obj.y2 - oy) * scale,
      };
    case 'rect':
    case 'ellipse':
    case 'image':
      return {
        ...obj,
        x: tx + (obj.x - ox) * scale,
        y: ty + (obj.y - oy) * scale,
        w: obj.w * scale,
        h: obj.h * scale,
      };
    case 'text':
      return {
        ...obj,
        x: tx + (obj.x - ox) * scale,
        y: ty + (obj.y - oy) * scale,
        fontSize: Math.max(8, obj.fontSize * scale),
      };
  }
}

/**
 * Keep canvas size fixed (fullscreen). Scale and center all content so it fits.
 * Declared sizeMm on objects is preserved for labels.
 */
export function scaleContentToFixedCanvas(
  layers: Layer[],
  canvasW: number,
  canvasH: number,
  pad = CANVAS_PAD_PX,
): Layer[] {
  const bounds = contentBounds(layers);
  if (!bounds) return layers;

  const availW = Math.max(1, canvasW - pad * 2);
  const availH = Math.max(1, canvasH - pad * 2);
  const scale = Math.min(availW / bounds.w, availH / bounds.h);

  const contentW = bounds.w * scale;
  const contentH = bounds.h * scale;
  const tx = (canvasW - contentW) / 2;
  const ty = (canvasH - contentH) / 2;

  return layers.map((layer) => ({
    ...layer,
    objects: layer.objects.map((obj) =>
      scaleObject(obj, bounds.x, bounds.y, scale, tx, ty),
    ),
  }));
}

/** Natural px size from mm, then fit+center into the current canvas. */
export function naturalSizePx(widthMm: number, heightMm: number): { w: number; h: number } {
  return {
    w: Math.max(1, mmToPx(widthMm)),
    h: Math.max(1, mmToPx(heightMm)),
  };
}

/** Scale object around a fixed pivot point. */
export function scaleObjectAround(
  obj: CanvasObject,
  ox: number,
  oy: number,
  scale: number,
): CanvasObject {
  return scaleObject(obj, ox, oy, scale, ox, oy);
}

function pointInRect(
  px: number,
  py: number,
  r: { x: number; y: number; w: number; h: number },
) {
  return px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h;
}

/** mm per canvas-pixel from a calibrated image, or null. */
export function imageMmPerPx(
  img: Extract<CanvasObject, { type: 'image' }>,
): number | null {
  if (!img.sizeMm || img.sizeMm.w <= 0 || img.w <= 0) return null;
  return img.sizeMm.w / Math.abs(img.w);
}

/** Find calibrated image under a line. */
export function findScaleImageUnderLine(
  layers: Layer[],
  line: Extract<CanvasObject, { type: 'line' | 'arrow' }>,
): Extract<CanvasObject, { type: 'image' }> | null {
  for (const layer of layers) {
    for (const obj of layer.objects) {
      if (obj.type === 'image' && obj.sizeMm && lineOverlapsImage(line, obj)) {
        return obj;
      }
    }
  }
  return null;
}

/** Length in mm using drawing calibration when available. */
export function lengthPxToMmScaled(
  lengthPx: number,
  layers: Layer[],
  line: Extract<CanvasObject, { type: 'line' | 'arrow' }>,
): number {
  const img = findScaleImageUnderLine(layers, line);
  const mpp = img ? imageMmPerPx(img) : null;
  if (mpp != null) return lengthPx * mpp;
  return pxToMm(lengthPx);
}

export function lengthMmToPxScaled(
  lengthMm: number,
  layers: Layer[],
  line: Extract<CanvasObject, { type: 'line' | 'arrow' }>,
): number {
  const img = findScaleImageUnderLine(layers, line);
  const mpp = img ? imageMmPerPx(img) : null;
  if (mpp != null && mpp > 0) return lengthMm / mpp;
  return mmToPx(lengthMm);
}

/** Whether a line/arrow lies on top of (overlaps) an image. */
export function lineOverlapsImage(
  line: Extract<CanvasObject, { type: 'line' | 'arrow' }>,
  image: Extract<CanvasObject, { type: 'image' }>,
): boolean {
  const r = getObjectBounds(image);
  if (pointInRect(line.x1, line.y1, r) || pointInRect(line.x2, line.y2, r)) return true;

  // Segment vs AABB (Liang-Barsky-ish rejection)
  const minX = Math.min(line.x1, line.x2);
  const maxX = Math.max(line.x1, line.x2);
  const minY = Math.min(line.y1, line.y2);
  const maxY = Math.max(line.y1, line.y2);
  if (maxX < r.x || minX > r.x + r.w || maxY < r.y || minY > r.y + r.h) return false;

  // Sample a few points along the segment
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const x = line.x1 + (line.x2 - line.x1) * t;
    const y = line.y1 + (line.y2 - line.y1) * t;
    if (pointInRect(x, y, r)) return true;
  }
  return false;
}

/**
 * Calibration: the drawn line is the reference (real size = lengthMm).
 * Scale the underlay image(s) so the measured segment matches that size,
 * keep the line attached to the same place on the image, fit to canvas,
 * then save image sizeMm from the calibration (mm per pixel), not from screen px.
 */
export function resizeLineWithUnderlayImages(
  layers: Layer[],
  lineId: string,
  _targetLengthPx: number,
  lengthMm: number,
  canvasW: number,
  canvasH: number,
): Layer[] | null {
  let line: Extract<CanvasObject, { type: 'line' | 'arrow' }> | null = null;
  for (const layer of layers) {
    const found = layer.objects.find((o) => o.id === lineId);
    if (found && (found.type === 'line' || found.type === 'arrow') && found.calibrate) {
      line = found;
      break;
    }
  }
  if (!line) return null;

  const lineLenPx = Math.hypot(line.x2 - line.x1, line.y2 - line.y1) || 1;
  // How much the drawing must grow/shrink so that this line equals lengthMm at 96 DPI.
  const scale = Math.max(0.01, mmToPx(lengthMm) / lineLenPx);

  const ox = (line.x1 + line.x2) / 2;
  const oy = (line.y1 + line.y2) / 2;

  const underlayIds = new Set<string>();
  for (const layer of layers) {
    for (const obj of layer.objects) {
      if (obj.type === 'image' && lineOverlapsImage(line, obj)) {
        underlayIds.add(obj.id);
      }
    }
  }

  // Without an image under the line there is nothing to scale.
  if (underlayIds.size === 0) return null;

  // Scale the drawing (images) by the line reference; move the line with them
  // so it stays on the same feature — line is the ruler, image follows it.
  const scaled = layers.map((layer) => ({
    ...layer,
    objects: layer.objects.map((obj) => {
      if (underlayIds.has(obj.id)) {
        return scaleObjectAround(obj, ox, oy, scale);
      }
      if (obj.id === lineId && (obj.type === 'line' || obj.type === 'arrow')) {
        const next = scaleObjectAround(obj, ox, oy, scale) as Extract<
          CanvasObject,
          { type: 'line' | 'arrow' }
        >;
        return { ...next, sizeMm: { w: lengthMm, h: 0 }, calibrate: true };
      }
      return obj;
    }),
  }));

  const fitted = scaleContentToFixedCanvas(scaled, canvasW, canvasH);

  // Persist physical size from calibration: mmPerPx from the reference line.
  return fitted.map((layer) => {
    const calLine = layer.objects.find(
      (o) => o.id === lineId && (o.type === 'line' || o.type === 'arrow'),
    ) as Extract<CanvasObject, { type: 'line' | 'arrow' }> | undefined;
    const calLen = calLine
      ? Math.hypot(calLine.x2 - calLine.x1, calLine.y2 - calLine.y1) || 1
      : 1;
    const mmPerPx = lengthMm / calLen;

    return {
      ...layer,
      objects: layer.objects.map((obj) => {
        if (obj.id === lineId && (obj.type === 'line' || obj.type === 'arrow')) {
          return { ...obj, sizeMm: { w: lengthMm, h: 0 }, calibrate: true };
        }
        if (obj.type === 'image' && underlayIds.has(obj.id)) {
          const b = getObjectBounds(obj);
          return {
            ...obj,
            sizeMm: {
              w: roundMm(b.w * mmPerPx),
              h: roundMm(b.h * mmPerPx),
            },
          };
        }
        return obj;
      }),
    };
  });
}
