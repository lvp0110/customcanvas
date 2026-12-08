import type { CanvasObject, Layer, Point } from '../types';
import { getObjectBounds } from './draw';
import { mmToPx } from './units';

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
