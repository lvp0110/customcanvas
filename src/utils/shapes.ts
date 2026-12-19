import type { CanvasObject, FillStyle, Layer, Point, SizeMm, StrokeStyle } from '../types';
import { getObjectBounds } from './draw';
import { uid } from './id';
import { findDrawingMmPerPx, findScaleRefObject, pxSizeToMmCalibrated } from './layout';
import { getStoredTheme, THEME_CANVAS } from './theme';
import { PX_PER_MM, roundMm } from './units';

export const SHAPE_STROKE: StrokeStyle = {
  color: '#000000',
  width: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  dash: [],
};

function themeStroke(): StrokeStyle {
  return { ...SHAPE_STROKE, color: THEME_CANVAS[getStoredTheme()].ink };
}

export const SHAPE_FILL: FillStyle = {
  color: '#000000',
  opacity: 1,
  enabled: false,
};

/** Semi-transparent yellow fill for tiled sections. */
export const SECTION_FILL: FillStyle = {
  color: '#f5c518',
  opacity: 0.35,
  enabled: true,
};

export type DrawShapeKind = 'rect' | 'ellipse' | 'triangle' | 'polygon';

export type SectionLayout = {
  /** Left and right inset, mm. */
  insetXMm?: number;
  /** Top and bottom inset, mm. */
  insetYMm?: number;
  /** Horizontal gap between sections, mm. */
  gapXMm?: number;
  /** Vertical gap between sections, mm. */
  gapYMm?: number;
  /** Center sections by gaps and insets. Works for every section type. */
  centerInset?: boolean;
  /** Rectangle-only: recalculate right/bottom remainder and spread it evenly. */
  centerSize?: boolean;
};

export type SectionShape = 'rect' | 'circle';

export type SectionPresetDef = {
  w: number;
  h: number;
  label: string;
  shape: SectionShape;
};

function isSectionObject(
  obj: CanvasObject,
): obj is Extract<CanvasObject, { type: 'rect' | 'ellipse' }> & {
  section: true;
} {
  return (obj.type === 'rect' || obj.type === 'ellipse') && !!obj.section;
}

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
  options?: { sides?: number; id?: string; stroke?: StrokeStyle },
): CanvasObject {
  const { x, y, w, h } = bounds;
  const style = { ...themeStroke(), ...options?.stroke };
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

function pointInPolygon(point: Point, points: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const xi = points[i].x;
    const yi = points[i].y;
    const xj = points[j].x;
    const yj = points[j].y;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function pointInsideShape(shape: CanvasObject, point: Point): boolean {
  const b = getObjectBounds(shape);
  switch (shape.type) {
    case 'rect':
      return (
        point.x >= b.x &&
        point.x <= b.x + b.w &&
        point.y >= b.y &&
        point.y <= b.y + b.h
      );
    case 'ellipse': {
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const rx = b.w / 2 || 1;
      const ry = b.h / 2 || 1;
      const dx = (point.x - cx) / rx;
      const dy = (point.y - cy) / ry;
      return dx * dx + dy * dy <= 1;
    }
    case 'polygon':
      return pointInPolygon(point, shape.points);
    default:
      return false;
  }
}

function segmentsIntersect(a: Point, b: Point, c: Point, d: Point): boolean {
  const orient = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const onSeg = (p: Point, q: Point, r: Point) =>
    Math.min(p.x, r.x) - 1e-6 <= q.x &&
    q.x <= Math.max(p.x, r.x) + 1e-6 &&
    Math.min(p.y, r.y) - 1e-6 <= q.y &&
    q.y <= Math.max(p.y, r.y) + 1e-6;
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  if (Math.abs(o1) < 1e-6 && onSeg(a, c, b)) return true;
  if (Math.abs(o2) < 1e-6 && onSeg(a, d, b)) return true;
  if (Math.abs(o3) < 1e-6 && onSeg(c, a, d)) return true;
  if (Math.abs(o4) < 1e-6 && onSeg(c, b, d)) return true;
  return false;
}

function pointInRect(
  point: Point,
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  return (
    point.x >= rect.x - 1e-6 &&
    point.x <= rect.x + rect.w + 1e-6 &&
    point.y >= rect.y - 1e-6 &&
    point.y <= rect.y + rect.h + 1e-6
  );
}

function rectCorners(rect: { x: number; y: number; w: number; h: number }): Point[] {
  return [
    { x: rect.x, y: rect.y },
    { x: rect.x + rect.w, y: rect.y },
    { x: rect.x + rect.w, y: rect.y + rect.h },
    { x: rect.x, y: rect.y + rect.h },
  ];
}

function rectIntersectsShape(
  shape: CanvasObject,
  rect: { x: number; y: number; w: number; h: number },
): boolean {
  const corners = rectCorners(rect);
  if (corners.some((corner) => pointInsideShape(shape, corner))) return true;

  if (shape.type === 'polygon') {
    if (shape.points.some((point) => pointInRect(point, rect))) return true;
    const edges: [Point, Point][] = [
      [corners[0], corners[1]],
      [corners[1], corners[2]],
      [corners[2], corners[3]],
      [corners[3], corners[0]],
    ];
    for (let i = 0; i < shape.points.length; i++) {
      const a = shape.points[i];
      const b = shape.points[(i + 1) % shape.points.length];
      if (edges.some(([c, d]) => segmentsIntersect(a, b, c, d))) return true;
    }
    return false;
  }

  if (shape.type === 'ellipse') {
    const cx = shape.x + shape.w / 2;
    const cy = shape.y + shape.h / 2;
    if (pointInRect({ x: cx, y: cy }, rect)) return true;
    const rx = Math.abs(shape.w / 2) || 1;
    const ry = Math.abs(shape.h / 2) || 1;
    const nearestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
    const nearestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
    const dx = (nearestX - cx) / rx;
    const dy = (nearestY - cy) / ry;
    return dx * dx + dy * dy <= 1;
  }

  return false;
}

function circleIntersectsShape(
  shape: CanvasObject,
  circle: { x: number; y: number; w: number; h: number },
): boolean {
  const cx = circle.x + circle.w / 2;
  const cy = circle.y + circle.h / 2;
  const radius = Math.max(Math.abs(circle.w), Math.abs(circle.h)) / 2;
  if (pointInsideShape(shape, { x: cx, y: cy })) return true;

  if (shape.type === 'polygon') {
    if (shape.points.some((point) => Math.hypot(point.x - cx, point.y - cy) <= radius)) {
      return true;
    }
    for (let i = 0; i < shape.points.length; i++) {
      const a = shape.points[i];
      const b = shape.points[(i + 1) % shape.points.length];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((cx - a.x) * dx + (cy - a.y) * dy) / len2));
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      if (Math.hypot(px - cx, py - cy) <= radius) return true;
    }
    return false;
  }

  return rectIntersectsShape(shape, circle);
}

/** One drawing scale for both axes, measured from the figure bounds. */
function shapedParentMm(
  bounds: { w: number; h: number },
  layers: Layer[],
): { w: number; h: number; mpp: number } {
  const mpp = findDrawingMmPerPx(layers) ?? 1 / PX_PER_MM;
  return { w: bounds.w * mpp, h: bounds.h * mpp, mpp };
}

export function canFillWithSections(obj: CanvasObject | null): boolean {
  if (!obj) return false;
  if ((obj.type === 'rect' || obj.type === 'ellipse') && obj.section) return false;
  return obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'polygon';
}

const LINE_JOIN_EPS = 3;

type DrawableLine = Extract<CanvasObject, { type: 'line' | 'arrow' }>;

function isDrawableLine(obj: CanvasObject): obj is DrawableLine {
  return (obj.type === 'line' || obj.type === 'arrow') && !obj.calibrate;
}

function endpointKey(p: Point, eps = LINE_JOIN_EPS): string {
  return `${Math.round(p.x / eps) * eps}:${Math.round(p.y / eps) * eps}`;
}

function avgPoint(points: Point[]): Point {
  const n = points.length || 1;
  return {
    x: points.reduce((s, p) => s + p.x, 0) / n,
    y: points.reduce((s, p) => s + p.y, 0) / n,
  };
}

/**
 * Find a closed loop of connected lines starting from seed line id.
 * Endpoints within a few px are treated as the same vertex (matches snap).
 */
export function findClosedLineLoop(
  objects: CanvasObject[],
  seedId: string,
): { points: Point[]; lineIds: string[] } | null {
  const lines = objects.filter(isDrawableLine);
  const seed = lines.find((l) => l.id === seedId);
  if (!seed) return null;

  type Edge = { lineId: string; aKey: string; bKey: string; a: Point; b: Point };
  const edges: Edge[] = lines.map((l) => ({
    lineId: l.id,
    aKey: endpointKey({ x: l.x1, y: l.y1 }),
    bKey: endpointKey({ x: l.x2, y: l.y2 }),
    a: { x: l.x1, y: l.y1 },
    b: { x: l.x2, y: l.y2 },
  }));

  const byNode = new Map<string, Edge[]>();
  const nodePts = new Map<string, Point[]>();
  for (const e of edges) {
    if (!byNode.has(e.aKey)) byNode.set(e.aKey, []);
    if (!byNode.has(e.bKey)) byNode.set(e.bKey, []);
    byNode.get(e.aKey)!.push(e);
    byNode.get(e.bKey)!.push(e);
    if (!nodePts.has(e.aKey)) nodePts.set(e.aKey, []);
    if (!nodePts.has(e.bKey)) nodePts.set(e.bKey, []);
    nodePts.get(e.aKey)!.push(e.a);
    nodePts.get(e.bKey)!.push(e.b);
  }

  const startKey = endpointKey({ x: seed.x1, y: seed.y1 });
  const startEdge = edges.find((e) => e.lineId === seedId);
  if (!startEdge) return null;

  // Walk the cycle: at each vertex pick the unused edge.
  const used = new Set<string>();
  const lineIds: string[] = [];
  const vertexKeys: string[] = [];

  let currentKey = startKey;
  let guard = 0;
  while (guard++ < edges.length + 2) {
    vertexKeys.push(currentKey);
    const candidates = (byNode.get(currentKey) ?? []).filter(
      (e) => !used.has(e.lineId),
    );
    if (!candidates.length) return null;

    // Prefer continuing the seed first, then any unused edge.
    const next =
      candidates.find((e) => e.lineId === seedId && used.size === 0) ??
      candidates[0];
    used.add(next.lineId);
    lineIds.push(next.lineId);
    const nextKey = next.aKey === currentKey ? next.bKey : next.aKey;

    if (nextKey === startKey && used.size >= 3) {
      // Closed loop with at least 3 sides.
      const points = vertexKeys.map((k) => avgPoint(nodePts.get(k) ?? [{ x: 0, y: 0 }]));
      return { points, lineIds };
    }
    currentKey = nextKey;
    if (used.size > edges.length) return null;
  }
  return null;
}

/** Whether seed line (or selected object) belongs to a closed line figure. */
export function hasClosedLineFigure(
  objects: CanvasObject[],
  seedId: string,
): boolean {
  return findClosedLineLoop(objects, seedId) != null;
}

/** Build a fillable polygon from a closed line loop. */
export function polygonFromClosedLines(
  objects: CanvasObject[],
  seedId: string,
  layers: Layer[],
): { polygon: CanvasObject; lineIds: string[] } | null {
  const loop = findClosedLineLoop(objects, seedId);
  if (!loop || loop.points.length < 3) return null;

  const polygon: CanvasObject = {
    id: uid('poly'),
    type: 'polygon',
    points: loop.points,
    style: themeStroke(),
    fill: { ...SHAPE_FILL },
    closed: true,
  };
  const b = getObjectBounds(polygon);
  const sizeMm = pxSizeToMmCalibrated(b.w, b.h, layers);
  // The scale line is removed with the loop. Keep that drawing scale on the polygon
  // so section fill still measures the figure in the calibrated millimetres.
  const scaleRef = findScaleRefObject(layers);
  const keepScale = !!scaleRef && loop.lineIds.includes(scaleRef.id);
  return {
    polygon: { ...polygon, sizeMm, ...(keepScale ? { scaleRef: true } : {}) },
    lineIds: loop.lineIds,
  };
}

export function sectionPresetKey(
  w: number,
  h: number,
  shape: SectionShape = 'rect',
): string {
  return shape === 'circle' ? `d${w}` : `${w}x${h}`;
}

export function shapeHasSectionPreset(
  objects: CanvasObject[],
  parentId: string,
  preset: string,
): boolean {
  return objects.some(
    (o) =>
      isSectionObject(o) && o.parentId === parentId && o.sectionPreset === preset,
  );
}

/** Active section preset key for a parent, if any. */
export function findActiveSectionPreset(
  objects: CanvasObject[],
  parentId: string,
): string | null {
  for (const o of objects) {
    if (isSectionObject(o) && o.parentId === parentId && o.sectionPreset) {
      return o.sectionPreset;
    }
  }
  return null;
}

export function isSectionOfParent(obj: CanvasObject, parentId: string): boolean {
  return isSectionObject(obj) && obj.parentId === parentId;
}

export type SectionFillResult = {
  objects: CanvasObject[];
  /** Values to show in inset/gap fields (mm). */
  insetXMm: number;
  insetYMm: number;
  gapXMm: number;
  gapYMm: number;
};

function layoutGaps(layout: SectionLayout): { gapX: number; gapY: number } {
  return {
    gapX: Math.max(0, layout.gapXMm ?? 0),
    gapY: Math.max(0, layout.gapYMm ?? 0),
  };
}

function layoutInsets(layout: SectionLayout): { insetX: number; insetY: number } {
  return {
    insetX: Math.max(0, layout.insetXMm ?? 0),
    insetY: Math.max(0, layout.insetYMm ?? 0),
  };
}

function insetResult(insetX: number, insetY: number): Pick<
  SectionFillResult,
  'insetXMm' | 'insetYMm'
> {
  return {
    insetXMm: roundMm(insetX),
    insetYMm: roundMm(insetY),
  };
}

/** How many full sections fit in `avail` without shrinking the last one. */
function countFullSections(avail: number, size: number, gap: number): number {
  if (avail < size - 1e-6 || size <= 0) return 0;
  return Math.floor((avail + gap) / (size + gap) + 1e-9);
}

/**
 * Split a right/bottom remainder onto both sides of one axis.
 * User gap stays unchanged; leftover size becomes equal edge sections.
 */
function sizeCenteredAxis(
  avail: number,
  size: number,
  gap: number,
): number[] {
  const full = countFullSections(avail, size, gap);
  if (full < 1) return [];
  const used = full * size + (full - 1) * gap;
  const leftover = avail - used;
  if (leftover < 0.1) return Array.from({ length: full }, () => size);

  const edgeGaps = 2 * gap;
  const piece = (leftover - edgeGaps) / 2;
  if (piece >= 0.1) {
    return [piece, ...Array.from({ length: full }, () => size), piece];
  }

  // Remainder is too small for two gapped edge sections. Keep the user gap
  // and split the leftover itself, without inventing a larger gap.
  const plainPiece = leftover / 2;
  if (plainPiece >= 0.1 && gap <= 1e-6) {
    return [plainPiece, ...Array.from({ length: full }, () => size), plainPiece];
  }
  return Array.from({ length: full }, () => size);
}

/**
 * Rectangle size centering.
 * A remainder section on the right or bottom is recalculated and split evenly
 * onto the opposite sides. Gaps stay exactly as entered.
 */
function fillRectsSizeCentered(
  parent: CanvasObject,
  sectionMm: { w: number; h: number },
  layers: Layer[],
  preset: string | undefined,
  layout: SectionLayout,
): SectionFillResult {
  const { gapX, gapY } = layoutGaps(layout);
  const { insetX, insetY } = layoutInsets(layout);
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(insetX, insetY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;

  const parentMm = parentSizeMm(parent, layers, bounds);
  const sectionW = Math.max(0.1, sectionMm.w);
  const sectionH = Math.max(0.1, sectionMm.h);
  const mppX = parentMm.w / bounds.w;
  const mppY = parentMm.h / bounds.h;
  const presetKey = preset ?? sectionPresetKey(sectionW, sectionH, 'rect');

  const widths = sizeCenteredAxis(parentMm.w - 2 * insetX, sectionW, gapX);
  const heights = sizeCenteredAxis(parentMm.h - 2 * insetY, sectionH, gapY);
  if (!widths.length || !heights.length) return empty;

  const cells: CanvasObject[] = [];
  let yMm = insetY;
  for (let row = 0; row < heights.length; row++) {
    const cellHmm = heights[row];
    let xMm = insetX;
    for (let col = 0; col < widths.length; col++) {
      const cellWmm = widths[col];
      const x = bounds.x + xMm / mppX;
      const y = bounds.y + yMm / mppY;
      const w = cellWmm / mppX;
      const h = cellHmm / mppY;
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (pointInsideShape(parent, { x: cx, y: cy })) {
        cells.push({
          id: uid('rect'),
          type: 'rect',
          x,
          y,
          w,
          h,
          style: themeStroke(),
          fill: { ...SECTION_FILL },
          sizeMm: { w: roundMm(cellWmm), h: roundMm(cellHmm) },
          section: true,
          parentId: parent.id,
          sectionPreset: presetKey,
        });
      }
      xMm += cellWmm + gapX;
    }
    yMm += cellHmm + gapY;
  }

  if (!cells.length) return empty;
  return {
    objects: cells,
    ...insetResult(insetX, insetY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
}

/**
 * Gap/inset centering for rectangles.
 * Full section sizes stay unchanged; leftover space is split into equal margins.
 */
function fillRectsCentered(
  parent: CanvasObject,
  sectionMm: { w: number; h: number },
  layers: Layer[],
  preset: string | undefined,
  layout: SectionLayout,
): SectionFillResult {
  const { gapX, gapY } = layoutGaps(layout);
  const { insetX: insetMinX, insetY: insetMinY } = layoutInsets(layout);
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(insetMinX, insetMinY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;

  const parentMm = parentSizeMm(parent, layers, bounds);
  const sectionW = Math.max(0.1, sectionMm.w);
  const sectionH = Math.max(0.1, sectionMm.h);
  const mppX = parentMm.w / bounds.w;
  const mppY = parentMm.h / bounds.h;
  const presetKey = preset ?? sectionPresetKey(sectionW, sectionH, 'rect');

  const nCols = countFullSections(parentMm.w - 2 * insetMinX, sectionW, gapX);
  const nRows = countFullSections(parentMm.h - 2 * insetMinY, sectionH, gapY);
  if (nCols < 1 || nRows < 1) return empty;

  const blockW = nCols * sectionW + (nCols - 1) * gapX;
  const blockH = nRows * sectionH + (nRows - 1) * gapY;
  const insetX = (parentMm.w - blockW) / 2;
  const insetY = (parentMm.h - blockH) / 2;

  const cells: CanvasObject[] = [];
  for (let row = 0; row < nRows; row++) {
    for (let col = 0; col < nCols; col++) {
      const xMm = insetX + col * (sectionW + gapX);
      const yMm = insetY + row * (sectionH + gapY);
      const x = bounds.x + xMm / mppX;
      const y = bounds.y + yMm / mppY;
      const w = sectionW / mppX;
      const h = sectionH / mppY;
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (!pointInsideShape(parent, { x: cx, y: cy })) continue;

      cells.push({
        id: uid('rect'),
        type: 'rect',
        x,
        y,
        w,
        h,
        style: themeStroke(),
        fill: { ...SECTION_FILL },
        sizeMm: { w: roundMm(sectionW), h: roundMm(sectionH) },
        section: true,
        parentId: parent.id,
        sectionPreset: presetKey,
      });
    }
  }

  if (!cells.length) return empty;
  return {
    objects: cells,
    ...insetResult(insetX, insetY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
}

function parentSizeMm(
  parent: CanvasObject,
  layers: Layer[],
  bounds: { w: number; h: number },
): { w: number; h: number } {
  if ('sizeMm' in parent && parent.sizeMm && parent.sizeMm.w > 0 && parent.sizeMm.h > 0) {
    return { w: parent.sizeMm.w, h: parent.sizeMm.h };
  }
  return pxSizeToMmCalibrated(bounds.w, bounds.h, layers);
}

/**
 * Circles keep fixed diameter and are evenly spaced over the figure.
 * Inset and gap are derived from leftover space (same spacing to edges and between).
 */
export function fillCirclesEvenly(
  parent: CanvasObject,
  diameterMm: number,
  layers: Layer[],
  preset?: string,
): SectionFillResult {
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(0, 0),
    gapXMm: 0,
    gapYMm: 0,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;

  const parentMm = parentSizeMm(parent, layers, bounds);
  const D = Math.max(0.1, diameterMm);
  const mppX = parentMm.w / bounds.w;
  const mppY = parentMm.h / bounds.h;
  const presetKey = preset ?? sectionPresetKey(D, D, 'circle');

  const nCols = Math.floor(parentMm.w / D + 1e-9);
  const nRows = Math.floor(parentMm.h / D + 1e-9);
  if (nCols < 1 || nRows < 1) return empty;

  // Equal spacing including margins: leftover / (count + 1)
  const gapX = (parentMm.w - nCols * D) / (nCols + 1);
  const gapY = (parentMm.h - nRows * D) / (nRows + 1);
  const insetX = gapX;
  const insetY = gapY;

  const objects: CanvasObject[] = [];
  for (let row = 0; row < nRows; row++) {
    for (let col = 0; col < nCols; col++) {
      const xMm = insetX + col * (D + gapX);
      const yMm = insetY + row * (D + gapY);
      const x = bounds.x + xMm / mppX;
      const y = bounds.y + yMm / mppY;
      const w = D / mppX;
      const h = D / mppY;
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (!pointInsideShape(parent, { x: cx, y: cy })) continue;

      objects.push({
        id: uid('ellipse'),
        type: 'ellipse',
        x,
        y,
        w,
        h,
        style: themeStroke(),
        fill: { ...SECTION_FILL },
        sizeMm: { w: roundMm(D), h: roundMm(D) },
        section: true,
        parentId: parent.id,
        sectionPreset: presetKey,
      });
    }
  }

  if (!objects.length) return empty;

  return {
    objects,
    ...insetResult(insetX, insetY),
    gapXMm: roundMm(gapX),
    gapYMm: roundMm(gapY),
  };
}

export type CircleLayoutPrefer = 'inset' | 'gap';

function placeCircleGrid(
  parent: CanvasObject,
  D: number,
  bounds: { x: number; y: number; w: number; h: number },
  parentMm: { w: number; h: number },
  insetX: number,
  gapX: number,
  insetY: number,
  gapY: number,
  nCols: number,
  nRows: number,
  presetKey: string,
): CanvasObject[] {
  const mppX = parentMm.w / bounds.w;
  const mppY = parentMm.h / bounds.h;
  const objects: CanvasObject[] = [];

  for (let row = 0; row < nRows; row++) {
    for (let col = 0; col < nCols; col++) {
      const xMm = insetX + col * (D + gapX);
      const yMm = insetY + row * (D + gapY);
      const x = bounds.x + xMm / mppX;
      const y = bounds.y + yMm / mppY;
      const w = D / mppX;
      const h = D / mppY;
      const cx = x + w / 2;
      const cy = y + h / 2;
      if (!pointInsideShape(parent, { x: cx, y: cy })) continue;

      objects.push({
        id: uid('ellipse'),
        type: 'ellipse',
        x,
        y,
        w,
        h,
        style: themeStroke(),
        fill: { ...SECTION_FILL },
        sizeMm: { w: roundMm(D), h: roundMm(D) },
        section: true,
        parentId: parent.id,
        sectionPreset: presetKey,
      });
    }
  }
  return objects;
}

/**
 * Manual inset/gap for circles, still spread evenly over the figure.
 * - prefer "gap": keep gap, center with equal edge insets (updates inset).
 * - prefer "inset": keep outer inset, shrink work area, even-pack inside new contour (updates gap).
 */
export function fillCirclesManualEven(
  parent: CanvasObject,
  diameterMm: number,
  layers: Layer[],
  layout: SectionLayout = {},
  prefer: CircleLayoutPrefer = 'gap',
  preset?: string,
): SectionFillResult {
  const { insetX: insetInX, insetY: insetInY } = layoutInsets(layout);
  const { gapX: gapXIn, gapY: gapYIn } = layoutGaps(layout);
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(insetInX, insetInY),
    gapXMm: gapXIn,
    gapYMm: gapYIn,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;

  const parentMm = parentSizeMm(parent, layers, bounds);
  const D = Math.max(0.1, diameterMm);
  const presetKey = preset ?? sectionPresetKey(D, D, 'circle');

  let placeInsetX = 0;
  let placeGapX = 0;
  let placeInsetY = 0;
  let placeGapY = 0;
  let nCols = 0;
  let nRows = 0;
  let showInsetX = insetInX;
  let showInsetY = insetInY;
  let showGapX = gapXIn;
  let showGapY = gapYIn;

  if (prefer === 'gap') {
    // Fixed gaps between circles; center the grid (equal margins per axis).
    placeGapX = gapXIn;
    placeGapY = gapYIn;
    nCols = Math.floor((parentMm.w + placeGapX) / (D + placeGapX) + 1e-9);
    nRows = Math.floor((parentMm.h + placeGapY) / (D + placeGapY) + 1e-9);
    if (nCols < 1 || nRows < 1) return empty;
    const blockW = nCols * D + (nCols - 1) * placeGapX;
    const blockH = nRows * D + (nRows - 1) * placeGapY;
    placeInsetX = (parentMm.w - blockW) / 2;
    placeInsetY = (parentMm.h - blockH) / 2;
    showInsetX = roundMm(placeInsetX);
    showInsetY = roundMm(placeInsetY);
    showGapX = roundMm(gapXIn);
    showGapY = roundMm(gapYIn);
  } else {
    // Fixed outer inset → new inner contour; evenly pack circles inside it.
    const availW = parentMm.w - 2 * insetInX;
    const availH = parentMm.h - 2 * insetInY;
    if (availW < D - 1e-6 || availH < D - 1e-6) return empty;
    nCols = Math.floor(availW / D + 1e-9);
    nRows = Math.floor(availH / D + 1e-9);
    if (nCols < 1 || nRows < 1) return empty;

    // Equal spacing inside the reduced contour (edge padding + gaps).
    const spaceX = (availW - nCols * D) / (nCols + 1);
    const spaceY = (availH - nRows * D) / (nRows + 1);
    placeGapX = spaceX;
    placeGapY = spaceY;
    placeInsetX = insetInX + spaceX;
    placeInsetY = insetInY + spaceY;
    showInsetX = roundMm(insetInX);
    showInsetY = roundMm(insetInY);
    showGapX = roundMm(spaceX);
    showGapY = roundMm(spaceY);
  }

  const objects = placeCircleGrid(
    parent,
    D,
    bounds,
    parentMm,
    placeInsetX,
    placeGapX,
    placeInsetY,
    placeGapY,
    nCols,
    nRows,
    presetKey,
  );
  if (!objects.length) return empty;

  return {
    objects,
    ...insetResult(showInsetX, showInsetY),
    gapXMm: showGapX,
    gapYMm: showGapY,
  };
}

function shapedRectSection(
  parent: CanvasObject,
  rect: { x: number; y: number; w: number; h: number },
  sizeMm: { w: number; h: number },
  presetKey: string,
): CanvasObject {
  return {
    id: uid('rect'),
    type: 'rect',
    x: rect.x,
    y: rect.y,
    w: rect.w,
    h: rect.h,
    style: themeStroke(),
    fill: { ...SECTION_FILL },
    sizeMm: { w: roundMm(sizeMm.w), h: roundMm(sizeMm.h) },
    section: true,
    parentId: parent.id,
    sectionPreset: presetKey,
  };
}

function shapedCircleSection(
  parent: CanvasObject,
  circle: { x: number; y: number; w: number; h: number },
  diameterMm: number,
  presetKey: string,
): CanvasObject {
  return {
    id: uid('ellipse'),
    type: 'ellipse',
    x: circle.x,
    y: circle.y,
    w: circle.w,
    h: circle.h,
    style: themeStroke(),
    fill: { ...SECTION_FILL },
    sizeMm: { w: roundMm(diameterMm), h: roundMm(diameterMm) },
    section: true,
    parentId: parent.id,
    sectionPreset: presetKey,
  };
}

/**
 * Fill for polygons and ellipses.
 * Uses one mm-per-px for both axes and keeps every section that touches the figure.
 * Drawing clips those sections to the figure outline.
 */
function fillShapedFigureWithSections(
  parent: CanvasObject,
  sectionMm: { w: number; h: number },
  layers: Layer[],
  preset: string | undefined,
  layout: SectionLayout,
  sectionShape: SectionShape,
  evenPack: boolean,
  circlePrefer: CircleLayoutPrefer,
): SectionFillResult {
  const { gapX, gapY } = layoutGaps(layout);
  const { insetX, insetY } = layoutInsets(layout);
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(insetX, insetY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;
  const parentMm = shapedParentMm(bounds, layers);

  if (sectionShape === 'circle') {
    const D = Math.max(0.1, sectionMm.w);
    const presetKey = preset ?? sectionPresetKey(D, D, 'circle');
    let placeInsetX = insetX;
    let placeInsetY = insetY;
    let placeGapX = gapX;
    let placeGapY = gapY;
    let nCols = 0;
    let nRows = 0;
    let showInsetX = insetX;
    let showInsetY = insetY;
    let showGapX = gapX;
    let showGapY = gapY;

    if (evenPack && !layout.centerInset) {
      nCols = Math.floor(parentMm.w / D + 1e-9);
      nRows = Math.floor(parentMm.h / D + 1e-9);
      if (nCols < 1 || nRows < 1) return empty;
      placeGapX = (parentMm.w - nCols * D) / (nCols + 1);
      placeGapY = (parentMm.h - nRows * D) / (nRows + 1);
      placeInsetX = placeGapX;
      placeInsetY = placeGapY;
      showInsetX = roundMm(placeInsetX);
      showInsetY = roundMm(placeInsetY);
      showGapX = roundMm(placeGapX);
      showGapY = roundMm(placeGapY);
    } else if (circlePrefer === 'inset' && !layout.centerInset) {
      const availW = parentMm.w - 2 * insetX;
      const availH = parentMm.h - 2 * insetY;
      if (availW < D - 1e-6 || availH < D - 1e-6) return empty;
      nCols = Math.floor(availW / D + 1e-9);
      nRows = Math.floor(availH / D + 1e-9);
      if (nCols < 1 || nRows < 1) return empty;
      placeGapX = (availW - nCols * D) / (nCols + 1);
      placeGapY = (availH - nRows * D) / (nRows + 1);
      placeInsetX = insetX + placeGapX;
      placeInsetY = insetY + placeGapY;
    } else {
      nCols = Math.floor((parentMm.w + gapX) / (D + gapX) + 1e-9);
      nRows = Math.floor((parentMm.h + gapY) / (D + gapY) + 1e-9);
      if (nCols < 1 || nRows < 1) return empty;
      const blockW = nCols * D + (nCols - 1) * gapX;
      const blockH = nRows * D + (nRows - 1) * gapY;
      placeInsetX = (parentMm.w - blockW) / 2;
      placeInsetY = (parentMm.h - blockH) / 2;
      showInsetX = roundMm(placeInsetX);
      showInsetY = roundMm(placeInsetY);
    }

    const objects: CanvasObject[] = [];
    const sizePx = D / parentMm.mpp;
    for (let row = 0; row < nRows; row++) {
      for (let col = 0; col < nCols; col++) {
        const xMm = placeInsetX + col * (D + placeGapX);
        const yMm = placeInsetY + row * (D + placeGapY);
        const circle = {
          x: bounds.x + xMm / parentMm.mpp,
          y: bounds.y + yMm / parentMm.mpp,
          w: sizePx,
          h: sizePx,
        };
        if (!circleIntersectsShape(parent, circle)) continue;
        objects.push(shapedCircleSection(parent, circle, D, presetKey));
      }
    }
    if (!objects.length) return empty;
    return {
      objects,
      ...insetResult(showInsetX, showInsetY),
      gapXMm: showGapX,
      gapYMm: showGapY,
    };
  }

  const sectionW = Math.max(0.1, sectionMm.w);
  const sectionH = Math.max(0.1, sectionMm.h);
  const presetKey = preset ?? sectionPresetKey(sectionW, sectionH, 'rect');
  const objects: CanvasObject[] = [];

  const pushCell = (xMm: number, yMm: number, wMm: number, hMm: number) => {
    const rect = {
      x: bounds.x + xMm / parentMm.mpp,
      y: bounds.y + yMm / parentMm.mpp,
      w: wMm / parentMm.mpp,
      h: hMm / parentMm.mpp,
    };
    if (!rectIntersectsShape(parent, rect)) return;
    objects.push(shapedRectSection(parent, rect, { w: wMm, h: hMm }, presetKey));
  };

  if (layout.centerSize) {
    const widths = sizeCenteredAxis(parentMm.w - 2 * insetX, sectionW, gapX);
    const heights = sizeCenteredAxis(parentMm.h - 2 * insetY, sectionH, gapY);
    if (!widths.length || !heights.length) return empty;
    let yMm = insetY;
    for (const cellH of heights) {
      let xMm = insetX;
      for (const cellW of widths) {
        pushCell(xMm, yMm, cellW, cellH);
        xMm += cellW + gapX;
      }
      yMm += cellH + gapY;
    }
  } else if (layout.centerInset) {
    const nCols = countFullSections(parentMm.w - 2 * insetX, sectionW, gapX);
    const nRows = countFullSections(parentMm.h - 2 * insetY, sectionH, gapY);
    if (nCols < 1 || nRows < 1) return empty;
    const blockW = nCols * sectionW + (nCols - 1) * gapX;
    const blockH = nRows * sectionH + (nRows - 1) * gapY;
    const startX = (parentMm.w - blockW) / 2;
    const startY = (parentMm.h - blockH) / 2;
    for (let row = 0; row < nRows; row++) {
      for (let col = 0; col < nCols; col++) {
        pushCell(
          startX + col * (sectionW + gapX),
          startY + row * (sectionH + gapY),
          sectionW,
          sectionH,
        );
      }
    }
    if (!objects.length) return empty;
    return {
      objects,
      ...insetResult(startX, startY),
      gapXMm: gapX,
      gapYMm: gapY,
    };
  } else {
    const maxX = parentMm.w - insetX;
    const maxY = parentMm.h - insetY;
    if (maxX - insetX < 0.1 || maxY - insetY < 0.1) return empty;
    let yMm = insetY;
    while (yMm < maxY - 1e-6) {
      const cellH = Math.min(sectionH, maxY - yMm);
      if (cellH < 0.1) break;
      let xMm = insetX;
      while (xMm < maxX - 1e-6) {
        const cellW = Math.min(sectionW, maxX - xMm);
        if (cellW < 0.1) break;
        pushCell(xMm, yMm, cellW, cellH);
        xMm += sectionW + gapX;
      }
      yMm += sectionH + gapY;
    }
  }

  if (!objects.length) return empty;
  return { objects, ...insetResult(insetX, insetY), gapXMm: gapX, gapYMm: gapY };
}

/**
 * Tile rect sections with optional edge inset and inter-section gap (mm).
 * Edge cells shrink to the remaining space when needed.
 * Circles: evenPack (default) or manual even layout with fixed diameter.
 */
export function fillShapeWithSections(
  parent: CanvasObject,
  sectionMm: { w: number; h: number },
  layers: Layer[],
  preset?: string,
  layout: SectionLayout = {},
  sectionShape: SectionShape = 'rect',
  evenPack = true,
  circlePrefer: CircleLayoutPrefer = 'gap',
): SectionFillResult {
  // Rectangles keep the existing grid. Polygons and ellipses use a separate
  // fill: one scale for both axes, and every cell that touches the figure.
  if (parent.type === 'polygon' || parent.type === 'ellipse') {
    return fillShapedFigureWithSections(
      parent,
      sectionMm,
      layers,
      preset,
      layout,
      sectionShape,
      evenPack,
      circlePrefer,
    );
  }

  if (sectionShape === 'circle') {
    if (layout.centerInset) {
      return fillCirclesManualEven(
        parent,
        sectionMm.w,
        layers,
        layout,
        'gap',
        preset,
      );
    }
    return evenPack
      ? fillCirclesEvenly(parent, sectionMm.w, layers, preset)
      : fillCirclesManualEven(
          parent,
          sectionMm.w,
          layers,
          layout,
          circlePrefer,
          preset,
        );
  }

  // Size centering splits a right/bottom remainder onto both sides and keeps
  // the entered gaps. Gap centering is a separate full-size margin layout.
  if (layout.centerSize) {
    return fillRectsSizeCentered(parent, sectionMm, layers, preset, layout);
  }
  if (layout.centerInset) {
    return fillRectsCentered(parent, sectionMm, layers, preset, layout);
  }

  const { gapX, gapY } = layoutGaps(layout);
  const { insetX, insetY } = layoutInsets(layout);
  const empty: SectionFillResult = {
    objects: [],
    ...insetResult(insetX, insetY),
    gapXMm: gapX,
    gapYMm: gapY,
  };
  if (!canFillWithSections(parent)) return empty;

  const bounds = getObjectBounds(parent);
  if (bounds.w < 1 || bounds.h < 1) return empty;

  const parentMm = parentSizeMm(parent, layers, bounds);
  const sectionW = Math.max(0.1, sectionMm.w);
  const sectionH = Math.max(0.1, sectionMm.h);
  const mppX = parentMm.w / bounds.w;
  const mppY = parentMm.h / bounds.h;
  const presetKey = preset ?? sectionPresetKey(sectionW, sectionH, 'rect');

  const maxX = parentMm.w - insetX;
  const maxY = parentMm.h - insetY;
  if (maxX - insetX < 0.1 || maxY - insetY < 0.1) return empty;

  const cells: CanvasObject[] = [];
  let yMm = insetY;
  while (yMm < maxY - 1e-6) {
    const cellHmm = Math.min(sectionH, maxY - yMm);
    if (cellHmm < 0.1) break;

    let xMm = insetX;
    while (xMm < maxX - 1e-6) {
      const cellWmm = Math.min(sectionW, maxX - xMm);
      if (cellWmm < 0.1) break;

      const x = bounds.x + xMm / mppX;
      const y = bounds.y + yMm / mppY;
      const w = cellWmm / mppX;
      const h = cellHmm / mppY;
      const cx = x + w / 2;
      const cy = y + h / 2;

      if (pointInsideShape(parent, { x: cx, y: cy })) {
        cells.push({
          id: uid('rect'),
          type: 'rect',
          x,
          y,
          w,
          h,
          style: themeStroke(),
          fill: { ...SECTION_FILL },
          sizeMm: {
            w: roundMm(cellWmm),
            h: roundMm(cellHmm),
          },
          section: true,
          parentId: parent.id,
          sectionPreset: presetKey,
        });
      }

      xMm += sectionW + gapX;
    }
    yMm += sectionH + gapY;
  }

  return { objects: cells, ...insetResult(insetX, insetY), gapXMm: gapX, gapYMm: gapY };
}

export function parseSectionPreset(
  preset: string,
): { w: number; h: number; shape: SectionShape } | null {
  const circle = /^d(\d+(?:\.\d+)?)$/.exec(preset);
  if (circle) {
    const d = Number(circle[1]);
    return { w: d, h: d, shape: 'circle' };
  }
  const m = /^(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?)$/.exec(preset);
  if (!m) return null;
  return { w: Number(m[1]), h: Number(m[2]), shape: 'rect' };
}
