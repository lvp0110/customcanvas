import type { CanvasObject, FillStyle, SizeMm, StrokeStyle } from '../types';
import { uid } from './id';

export const SHAPE_STROKE: StrokeStyle = {
  color: '#000000',
  width: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  dash: [],
};

export const SHAPE_FILL: FillStyle = {
  color: '#000000',
  opacity: 1,
  enabled: false,
};

export type DrawShapeKind = 'rect' | 'ellipse' | 'triangle' | 'polygon';

export function normalizeRect(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { x: number; y: number; w: number; h: number } {
  const x = Math.min(x1, x2);
  const y = Math.min(y1, y2);
  return {
    x,
    y,
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

export function regularPolygon(
  cx: number,
  cy: number,
  w: number,
  h: number,
  sides: number,
) {
  const rx = w / 2;
  const ry = h / 2;
  const points = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    points.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return points;
}

export function trianglePoints(x: number, y: number, w: number, h: number) {
  return [
    { x: x + w / 2, y },
    { x: x + w, y: y + h },
    { x: x, y: y + h },
  ];
}

export function buildShapeFromBounds(
  kind: DrawShapeKind,
  bounds: { x: number; y: number; w: number; h: number },
  sizeMm: SizeMm,
  options?: { sides?: number; id?: string },
): CanvasObject {
  const { x, y, w, h } = bounds;
  const style = { ...SHAPE_STROKE };
  const fill = { ...SHAPE_FILL };
  const sides = Math.max(3, options?.sides ?? 6);

  switch (kind) {
    case 'rect':
      return {
        id: options?.id ?? uid('rect'),
        type: 'rect',
        x,
        y,
        w,
        h,
        style,
        fill,
        sizeMm,
      };
    case 'ellipse':
      return {
        id: options?.id ?? uid('ellipse'),
        type: 'ellipse',
        x,
        y,
        w,
        h,
        style,
        fill,
        sizeMm,
      };
    case 'triangle':
      return {
        id: options?.id ?? uid('poly'),
        type: 'polygon',
        points: trianglePoints(x, y, w, h),
        style,
        fill,
        closed: true,
        sizeMm,
      };
    case 'polygon':
      return {
        id: options?.id ?? uid('poly'),
        type: 'polygon',
        points: regularPolygon(x + w / 2, y + h / 2, w, h, sides),
        style,
        fill,
        closed: true,
        sizeMm,
      };
  }
}
