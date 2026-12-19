import type { CanvasObject, Layer, Point } from '../types';
import { getObjectBounds } from './draw';
import { findDrawingMmPerPx, pxSizeToMmCalibrated } from './layout';
import {
  canFillWithSections,
  isSectionOfParent,
  parseSectionPreset,
  pointInsideShape,
} from './shapes';
import { areaMmToM2, PX_PER_MM } from './units';

/** Snap tolerance for section edges, mm. */
const EDGE_EPS_MM = 1.5;

export type SuspensionSectionLine = {
  label: string;
  count: number;
  areaM2: number;
  circle: boolean;
};

export type SuspensionCalc = {
  figureCount: number;
  sections: SuspensionSectionLine[];
  sectionCount: number;
  sectionAreaM2: number;
  /** Whole material panels from panel area, plus 5% waste, rounded up. */
  panelCount: number;
  grid: {
    mainRunnerM: number;
    crossRunnerM: number;
    wallAngleM: number;
    hangers: number;
  } | null;
};

export type MaterialLayout = {
  sectionGapXMm: number;
  sectionGapYMm: number;
  sectionInsetXMm: number;
  sectionInsetYMm: number;
};

/** Extra material for the panel order quantity. */
const PANEL_WASTE_FACTOR = 1.05;

/** T-24 output size is the laid module minus 6 mm on each side. */
const T24_MATERIAL_DEDUCT_MM = 6;

function t24MaterialSizeMm(sizeMm: number): number {
  return Math.max(0, sizeMm - T24_MATERIAL_DEDUCT_MM);
}

/** Подсистема Т-24: материал без зазоров и без отступов. */
export function isT24MaterialLayout(layout: MaterialLayout): boolean {
  return (
    layout.sectionGapXMm <= 0 &&
    layout.sectionGapYMm <= 0 &&
    layout.sectionInsetXMm <= 0 &&
    layout.sectionInsetYMm <= 0
  );
}

const T24_SECTION_PRESETS = new Set(['1200x600', '600x1200', '600x600']);

/** Standard T-24 rectangles: 1200×600, including the rotated 600×1200, and 600×600. */
function isStandardT24Section(obj: CanvasObject): boolean {
  return (
    obj.type === 'rect' &&
    !!obj.section &&
    !!obj.sectionPreset &&
    T24_SECTION_PRESETS.has(obj.sectionPreset)
  );
}

function sectionParent(
  layers: Layer[],
  parentId: string | undefined,
): CanvasObject | null {
  if (!parentId) return null;
  for (const layer of layers) {
    const parent = layer.objects.find((obj) => obj.id === parentId);
    if (parent) return parent;
  }
  return null;
}

/** Every visible material section is a standard 1200×600 or 600×600 rectangle. */
function hasStandardT24Sections(layers: Layer[]): boolean {
  let found = false;
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if ((obj.type !== 'rect' && obj.type !== 'ellipse') || !obj.section) {
        continue;
      }
      if (!isStandardT24Section(obj)) return false;
      if (sectionParent(layers, obj.parentId)?.type !== 'rect') return false;
      found = true;
    }
  }
  return found;
}

/** T-24 runs only for standard rectangles laid without gaps or insets. */
export function isT24MaterialReady(
  layers: Layer[],
  layout: MaterialLayout,
): boolean {
  return isT24MaterialLayout(layout) && hasStandardT24Sections(layers);
}

const SOLO_SECTION_PRESETS = new Set([
  '1200x600',
  '600x1200',
  '600x600',
  'd800',
  'd1180',
]);

/** Standard SOLO sections: 1200×600, 600×600, Ø800 and Ø1180. */
function isStandardSoloSection(obj: CanvasObject): boolean {
  return (
    (obj.type === 'rect' || obj.type === 'ellipse') &&
    !!obj.section &&
    !!obj.sectionPreset &&
    SOLO_SECTION_PRESETS.has(obj.sectionPreset)
  );
}

/** Every visible material section is a standard SOLO size. */
export function isSoloMaterialReady(layers: Layer[]): boolean {
  let found = false;
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if ((obj.type !== 'rect' && obj.type !== 'ellipse') || !obj.section) {
        continue;
      }
      if (!isStandardSoloSection(obj)) return false;
      found = true;
    }
  }
  return found;
}

type RectMm = { x: number; y: number; w: number; h: number };
type Interval = { a: number; b: number };
type RunnerAxis = 'v' | 'h';
type RunnerSegMm = { axis: RunnerAxis; posMm: number; aMm: number; bMm: number };

export type RunnerLine = { x1: number; y1: number; x2: number; y2: number };

const PANEL_1200 = 1200;
const PANEL_600 = 600;
const SIZE_EPS_MM = 1.5;

/** First hanger offset from the start of the main runner, mm. */
const HANGER_START_MM = 300;
/** Hanger step along the main runner after the first offset, mm. */
const HANGER_STEP_MM = 900;

function mmPerPx(layers: Layer[]): number {
  const calibrated = findDrawingMmPerPx(layers);
  if (calibrated != null && calibrated > 0) return calibrated;
  return 1 / PX_PER_MM;
}

function declaredSizeMm(
  obj: CanvasObject,
  layers: Layer[],
): { w: number; h: number } {
  if ('sizeMm' in obj && obj.sizeMm && obj.sizeMm.w > 0 && obj.sizeMm.h > 0) {
    return obj.sizeMm;
  }
  const b = getObjectBounds(obj);
  return pxSizeToMmCalibrated(b.w, b.h, layers);
}

function polygonAreaMm2(points: Point[], mpp: number): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    sum += a.x * b.y - b.x * a.y;
  }
  return (Math.abs(sum) / 2) * mpp * mpp;
}

function polygonPerimeterMm(points: Point[], mpp: number): number {
  if (points.length < 2) return 0;
  let len = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    len += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return len * mpp;
}

/** Ramanujan approximation, result in mm. */
function ellipsePerimeterMm(widthMm: number, heightMm: number): number {
  const a = widthMm / 2;
  const b = heightMm / 2;
  if (a <= 0 || b <= 0) return 0;
  const h = ((a - b) / (a + b)) ** 2;
  return Math.PI * (a + b) * (1 + (3 * h) / (10 + Math.sqrt(4 - 3 * h)));
}

type FigurePlanTotals = {
  figureCount: number;
  areaM2: number;
  perimeterMm: number;
};

let figureCache: { layers: Layer[]; totals: FigurePlanTotals } | null = null;

function sumFigurePlan(layers: Layer[]): FigurePlanTotals {
  if (figureCache?.layers === layers) return figureCache.totals;
  let figureCount = 0;
  let areaM2 = 0;
  let perimeterMm = 0;
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      const metrics = figureMetrics(obj, layers);
      if (!metrics) continue;
      figureCount += 1;
      areaM2 += metrics.areaM2;
      perimeterMm += metrics.perimeterMm;
    }
  }
  const totals = { figureCount, areaM2, perimeterMm };
  figureCache = { layers, totals };
  return totals;
}

export function collectFigurePlanMetrics(layers: Layer[]): {
  areaM2: number;
  perimeterM: number;
} | null {
  const totals = sumFigurePlan(layers);
  if (!totals.figureCount) return null;
  return { areaM2: totals.areaM2, perimeterM: totals.perimeterMm / 1000 };
}

function figureMetrics(
  obj: CanvasObject,
  layers: Layer[],
): { areaM2: number; perimeterMm: number } | null {
  if (!canFillWithSections(obj)) return null;
  const mpp = mmPerPx(layers);

  if (obj.type === 'polygon') {
    return {
      areaM2: polygonAreaMm2(obj.points, mpp) / 1_000_000,
      perimeterMm: polygonPerimeterMm(obj.points, mpp),
    };
  }

  const size = declaredSizeMm(obj, layers);
  if (obj.type === 'ellipse') {
    return {
      areaM2: areaMmToM2(size.w, size.h, true),
      perimeterMm: ellipsePerimeterMm(size.w, size.h),
    };
  }

  return {
    areaM2: areaMmToM2(size.w, size.h, false),
    perimeterMm: 2 * (size.w + size.h),
  };
}

function parentFrame(parent: CanvasObject, layers: Layer[]) {
  const bounds = getObjectBounds(parent);
  const size = declaredSizeMm(parent, layers);
  return {
    bounds,
    size,
    mppX: size.w / Math.max(bounds.w, 1e-6),
    mppY: size.h / Math.max(bounds.h, 1e-6),
  };
}

function sectionRectMm(
  section: Extract<CanvasObject, { type: 'rect' | 'ellipse' }>,
  frame: ReturnType<typeof parentFrame>,
): RectMm {
  const b = getObjectBounds(section);
  const w =
    section.sizeMm && section.sizeMm.w > 0
      ? section.sizeMm.w
      : b.w * frame.mppX;
  const h =
    section.sizeMm && section.sizeMm.h > 0
      ? section.sizeMm.h
      : b.h * frame.mppY;
  return {
    x: (b.x - frame.bounds.x) * frame.mppX,
    y: (b.y - frame.bounds.y) * frame.mppY,
    w,
    h,
  };
}

function parentPointsMm(
  parent: CanvasObject,
  frame: ReturnType<typeof parentFrame>,
): Point[] | null {
  if (parent.type !== 'polygon') return null;
  return parent.points.map((p) => ({
    x: (p.x - frame.bounds.x) * frame.mppX,
    y: (p.y - frame.bounds.y) * frame.mppY,
  }));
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

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-12) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function pointInsideParent(
  parent: CanvasObject,
  point: Point,
  frame: ReturnType<typeof parentFrame>,
  poly: Point[] | null,
): boolean {
  if (parent.type === 'rect') {
    return (
      point.x >= -EDGE_EPS_MM &&
      point.x <= frame.size.w + EDGE_EPS_MM &&
      point.y >= -EDGE_EPS_MM &&
      point.y <= frame.size.h + EDGE_EPS_MM
    );
  }
  if (parent.type === 'ellipse') {
    const rx = frame.size.w / 2 || 1;
    const ry = frame.size.h / 2 || 1;
    const dx = (point.x - frame.size.w / 2) / rx;
    const dy = (point.y - frame.size.h / 2) / ry;
    return dx * dx + dy * dy <= 1 + EDGE_EPS_MM / Math.min(rx, ry);
  }
  if (poly) return pointInPolygon(point, poly);
  return false;
}

function pointOnParentBoundary(
  parent: CanvasObject,
  point: Point,
  frame: ReturnType<typeof parentFrame>,
  poly: Point[] | null,
): boolean {
  if (parent.type === 'rect') {
    const onX =
      Math.abs(point.x) <= EDGE_EPS_MM ||
      Math.abs(point.x - frame.size.w) <= EDGE_EPS_MM;
    const onY =
      Math.abs(point.y) <= EDGE_EPS_MM ||
      Math.abs(point.y - frame.size.h) <= EDGE_EPS_MM;
    const inX = point.x >= -EDGE_EPS_MM && point.x <= frame.size.w + EDGE_EPS_MM;
    const inY = point.y >= -EDGE_EPS_MM && point.y <= frame.size.h + EDGE_EPS_MM;
    return (onX && inY) || (onY && inX);
  }
  if (parent.type === 'ellipse') {
    const rx = frame.size.w / 2 || 1;
    const ry = frame.size.h / 2 || 1;
    const dx = (point.x - frame.size.w / 2) / rx;
    const dy = (point.y - frame.size.h / 2) / ry;
    const r = Math.hypot(dx, dy);
    return Math.abs(r - 1) * Math.min(rx, ry) <= EDGE_EPS_MM;
  }
  if (!poly || poly.length < 2) return false;
  for (let i = 0; i < poly.length; i++) {
    if (distToSegment(point, poly[i], poly[(i + 1) % poly.length]) <= EDGE_EPS_MM) {
      return true;
    }
  }
  return false;
}

function unionIntervals(intervals: Interval[]): Interval[] {
  if (!intervals.length) return [];
  const sorted = [...intervals].sort((a, b) => a.a - b.a || a.b - b.b);
  const out: Interval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i];
    const last = out[out.length - 1];
    if (cur.a <= last.b + EDGE_EPS_MM) last.b = Math.max(last.b, cur.b);
    else out.push({ ...cur });
  }
  return out;
}

function clipVerticalToParent(
  x: number,
  y0: number,
  y1: number,
  parent: CanvasObject,
  frame: ReturnType<typeof parentFrame>,
  poly: Point[] | null,
): Interval[] {
  const a = Math.min(y0, y1);
  const b = Math.max(y0, y1);
  if (b - a < 0.1) return [];

  if (parent.type === 'rect') {
    if (x < -EDGE_EPS_MM || x > frame.size.w + EDGE_EPS_MM) return [];
    const top = Math.max(a, 0);
    const bot = Math.min(b, frame.size.h);
    return bot - top >= 0.1 ? [{ a: top, b: bot }] : [];
  }

  if (parent.type === 'ellipse') {
    const rx = frame.size.w / 2;
    const ry = frame.size.h / 2;
    const cx = frame.size.w / 2;
    const cy = frame.size.h / 2;
    const dx = (x - cx) / (rx || 1);
    if (Math.abs(dx) > 1) return [];
    const half = ry * Math.sqrt(Math.max(0, 1 - dx * dx));
    const top = Math.max(a, cy - half);
    const bot = Math.min(b, cy + half);
    return bot - top >= 0.1 ? [{ a: top, b: bot }] : [];
  }

  if (!poly) return [];
  const hits: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if ((p.x - x) * (q.x - x) > 0) continue;
    if (Math.abs(p.x - q.x) < 1e-9) {
      if (Math.abs(p.x - x) <= EDGE_EPS_MM) {
        hits.push(p.y, q.y);
      }
      continue;
    }
    const t = (x - p.x) / (q.x - p.x);
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    hits.push(p.y + t * (q.y - p.y));
  }
  hits.sort((u, v) => u - v);
  const clipped: Interval[] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const top = Math.max(a, hits[i]);
    const bot = Math.min(b, hits[i + 1]);
    if (bot - top >= 0.1) clipped.push({ a: top, b: bot });
  }
  return clipped;
}

function clipHorizontalToParent(
  y: number,
  x0: number,
  x1: number,
  parent: CanvasObject,
  frame: ReturnType<typeof parentFrame>,
  poly: Point[] | null,
): Interval[] {
  const a = Math.min(x0, x1);
  const b = Math.max(x0, x1);
  if (b - a < 0.1) return [];

  if (parent.type === 'rect') {
    if (y < -EDGE_EPS_MM || y > frame.size.h + EDGE_EPS_MM) return [];
    const left = Math.max(a, 0);
    const right = Math.min(b, frame.size.w);
    return right - left >= 0.1 ? [{ a: left, b: right }] : [];
  }

  if (parent.type === 'ellipse') {
    const rx = frame.size.w / 2;
    const ry = frame.size.h / 2;
    const cx = frame.size.w / 2;
    const cy = frame.size.h / 2;
    const dy = (y - cy) / (ry || 1);
    if (Math.abs(dy) > 1) return [];
    const half = rx * Math.sqrt(Math.max(0, 1 - dy * dy));
    const left = Math.max(a, cx - half);
    const right = Math.min(b, cx + half);
    return right - left >= 0.1 ? [{ a: left, b: right }] : [];
  }

  if (!poly) return [];
  const hits: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    if ((p.y - y) * (q.y - y) > 0) continue;
    if (Math.abs(p.y - q.y) < 1e-9) {
      if (Math.abs(p.y - y) <= EDGE_EPS_MM) hits.push(p.x, q.x);
      continue;
    }
    const t = (y - p.y) / (q.y - p.y);
    if (t < -1e-6 || t > 1 + 1e-6) continue;
    hits.push(p.x + t * (q.x - p.x));
  }
  hits.sort((u, v) => u - v);
  const clipped: Interval[] = [];
  for (let i = 0; i + 1 < hits.length; i += 2) {
    const left = Math.max(a, hits[i]);
    const right = Math.min(b, hits[i + 1]);
    if (right - left >= 0.1) clipped.push({ a: left, b: right });
  }
  return clipped;
}

function nearMm(value: number, target: number): boolean {
  return Math.abs(value - target) <= SIZE_EPS_MM;
}

function is1200x600Section(
  section: Extract<CanvasObject, { type: 'rect' }>,
): boolean {
  const preset = section.sectionPreset;
  if (preset === '1200x600' || preset === '600x1200') return true;
  const w = section.sizeMm?.w ?? 0;
  const h = section.sizeMm?.h ?? 0;
  return (
    (nearMm(w, PANEL_1200) && nearMm(h, PANEL_600)) ||
    (nearMm(w, PANEL_600) && nearMm(h, PANEL_1200))
  );
}

/**
 * Main runner axis.
 * Default T-24: vertical. For 1200×600 the main runner follows the long side.
 */
function mainRunnerAxis(
  sections: Extract<CanvasObject, { type: 'rect' }>[],
): RunnerAxis {
  const sample =
    sections.find(
      (s) => s.sectionPreset === '1200x600' || s.sectionPreset === '600x1200',
    ) ?? sections.find(is1200x600Section);
  if (!sample) return 'v';
  if (sample.sectionPreset === '1200x600') return 'h';
  if (sample.sectionPreset === '600x1200') return 'v';
  const w = sample.sizeMm?.w ?? 0;
  const h = sample.sizeMm?.h ?? 0;
  return w >= h ? 'h' : 'v';
}

/**
 * Length of internal section grid lines.
 * Main runner follows mainAxis; the other axis is the cross runner.
 * Edges that meet the figure outline are excluded.
 */
function measureSectionGridMm(
  parent: CanvasObject,
  sections: RectMm[],
  layers: Layer[],
  mainAxis: RunnerAxis,
): {
  mainMm: number;
  crossMm: number;
  mainSegs: RunnerSegMm[];
  crossSegs: RunnerSegMm[];
} {
  const frame = parentFrame(parent, layers);
  const poly = parentPointsMm(parent, frame);

  const vertical = new Map<number, Interval[]>();
  const horizontal = new Map<number, Interval[]>();

  const add = (map: Map<number, Interval[]>, pos: number, a: number, b: number) => {
    const key = pos;
    const list = map.get(key);
    if (list) list.push({ a, b });
    else map.set(key, [{ a, b }]);
  };

  for (const s of sections) {
    add(vertical, s.x, s.y, s.y + s.h);
    add(vertical, s.x + s.w, s.y, s.y + s.h);
    add(horizontal, s.y, s.x, s.x + s.w);
    add(horizontal, s.y + s.h, s.x, s.x + s.w);
  }

  const measure = (
    map: Map<number, Interval[]>,
    axis: 'v' | 'h',
  ): { total: number; segs: RunnerSegMm[] } => {
    const entries = [...map.entries()]
      .map(([pos, intervals]) => ({ pos, intervals }))
      .sort((a, b) => a.pos - b.pos);
    const groups: { posSum: number; count: number; intervals: Interval[] }[] = [];
    for (const entry of entries) {
      const last = groups[groups.length - 1];
      const lastPos = last ? last.posSum / last.count : 0;
      if (last && Math.abs(entry.pos - lastPos) <= EDGE_EPS_MM) {
        last.posSum += entry.pos;
        last.count += 1;
        last.intervals.push(...entry.intervals);
      } else {
        groups.push({
          posSum: entry.pos,
          count: 1,
          intervals: [...entry.intervals],
        });
      }
    }

    let total = 0;
    const segs: RunnerSegMm[] = [];
    for (const group of groups) {
      const pos = group.posSum / group.count;
      for (const iv of unionIntervals(group.intervals)) {
        const clipped =
          axis === 'v'
            ? clipVerticalToParent(pos, iv.a, iv.b, parent, frame, poly)
            : clipHorizontalToParent(pos, iv.a, iv.b, parent, frame, poly);
        for (const part of clipped) {
          const mid =
            axis === 'v'
              ? { x: pos, y: (part.a + part.b) / 2 }
              : { x: (part.a + part.b) / 2, y: pos };
          if (!pointInsideParent(parent, mid, frame, poly)) continue;
          if (pointOnParentBoundary(parent, mid, frame, poly)) continue;
          total += part.b - part.a;
          segs.push({ axis, posMm: pos, aMm: part.a, bMm: part.b });
        }
      }
    }
    return { total, segs };
  };

  const verticalMeasure = measure(vertical, 'v');
  const horizontalMeasure = measure(horizontal, 'h');
  const main = mainAxis === 'h' ? horizontalMeasure : verticalMeasure;
  const cross = mainAxis === 'h' ? verticalMeasure : horizontalMeasure;
  return {
    mainMm: main.total,
    crossMm: cross.total,
    mainSegs: main.segs,
    crossSegs: cross.segs,
  };
}

function hangerPointsOnSeg(
  seg: RunnerSegMm,
  frame: ReturnType<typeof parentFrame>,
): Point[] {
  const length = seg.bMm - seg.aMm;
  return hangerOffsetsMm(length).map((offset) => {
    const along = seg.aMm + offset;
    return seg.axis === 'v'
      ? mmPointToCanvas(seg.posMm, along, frame)
      : mmPointToCanvas(along, seg.posMm, frame);
  });
}

function hangerOffsetsMm(lengthMm: number): number[] {
  if (lengthMm < HANGER_START_MM) return [];
  const end = lengthMm - HANGER_START_MM;
  const offsets: number[] = [HANGER_START_MM];
  if (end <= HANGER_START_MM + 0.5) return offsets;

  for (
    let pos = HANGER_START_MM + HANGER_STEP_MM;
    pos < end - 0.5;
    pos += HANGER_STEP_MM
  ) {
    offsets.push(pos);
  }
  offsets.push(end);
  return offsets;
}

function mmPointToCanvas(
  xMm: number,
  yMm: number,
  frame: ReturnType<typeof parentFrame>,
): Point {
  return {
    x: frame.bounds.x + xMm / frame.mppX,
    y: frame.bounds.y + yMm / frame.mppY,
  };
}

function runnerSegToCanvas(
  seg: RunnerSegMm,
  frame: ReturnType<typeof parentFrame>,
): RunnerLine {
  if (seg.axis === 'v') {
    const a = mmPointToCanvas(seg.posMm, seg.aMm, frame);
    const b = mmPointToCanvas(seg.posMm, seg.bMm, frame);
    return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
  }
  const a = mmPointToCanvas(seg.aMm, seg.posMm, frame);
  const b = mmPointToCanvas(seg.bMm, seg.posMm, frame);
  return { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
}

type MeasuredGrid = {
  measured: ReturnType<typeof measureSectionGridMm>;
  frame: ReturnType<typeof parentFrame>;
};

let gridCache: { layers: Layer[]; key: string; grids: MeasuredGrid[] } | null = null;

function layoutKey(layout: MaterialLayout): string {
  return `${layout.sectionGapXMm}|${layout.sectionGapYMm}|${layout.sectionInsetXMm}|${layout.sectionInsetYMm}`;
}

function measureT24Grids(layers: Layer[], layout: MaterialLayout): MeasuredGrid[] {
  if (!isT24MaterialReady(layers, layout)) return [];
  const key = layoutKey(layout);
  if (gridCache?.layers === layers && gridCache.key === key) return gridCache.grids;

  const grids: MeasuredGrid[] = [];
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (!canFillWithSections(obj)) continue;
      const frame = parentFrame(obj, layers);
      const sections = collectRectSections(layers, obj.id);
      const rects = sections.map((s) => sectionRectMm(s, frame));
      if (!rects.length) continue;
      grids.push({
        measured: measureSectionGridMm(obj, rects, layers, mainRunnerAxis(sections)),
        frame,
      });
    }
  }
  gridCache = { layers, key, grids };
  return grids;
}

/** Runners and hanger marks for the T-24 layout, measured once per canvas pass. */
export function collectT24Overlay(
  layers: Layer[],
  layout: MaterialLayout,
): { main: RunnerLine[]; cross: RunnerLine[]; hangers: Point[] } {
  const main: RunnerLine[] = [];
  const cross: RunnerLine[] = [];
  const hangers: Point[] = [];
  for (const { measured, frame } of measureT24Grids(layers, layout)) {
    for (const seg of measured.mainSegs) {
      main.push(runnerSegToCanvas(seg, frame));
      hangers.push(...hangerPointsOnSeg(seg, frame));
    }
    for (const seg of measured.crossSegs) cross.push(runnerSegToCanvas(seg, frame));
  }
  return { main, cross, hangers };
}

function collectRectSections(
  layers: Layer[],
  parentId: string,
): Extract<CanvasObject, { type: 'rect' }>[] {
  const out: Extract<CanvasObject, { type: 'rect' }>[] = [];
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (obj.type === 'rect' && isSectionOfParent(obj, parentId)) out.push(obj);
    }
  }
  return out;
}

function panelAreaMm2(w: number, h: number, circle: boolean): number {
  return areaMmToM2(w, h, circle) * 1_000_000;
}

/** Section totals and whole panels from the laid material, in one pass. */
function collectMaterial(
  layers: Layer[],
  deductT24: boolean,
): {
  sections: SuspensionSectionLine[];
  sectionCount: number;
  sectionAreaM2: number;
  panelCount: number;
} {
  const bySize = new Map<
    string,
    { w: number; h: number; count: number; circle: boolean }
  >();
  const byPanel = new Map<string, { areaMm2: number; panelMm2: number }>();

  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (
        (obj.type !== 'rect' && obj.type !== 'ellipse') ||
        !obj.section ||
        !obj.sizeMm ||
        obj.sizeMm.w <= 0 ||
        obj.sizeMm.h <= 0
      ) {
        continue;
      }

      const circle = obj.type === 'ellipse';
      const laidW = obj.sizeMm.w;
      const laidH = obj.sizeMm.h;
      const sizeKey = circle ? `d${laidW}` : `${laidW}×${laidH}`;
      const sized = bySize.get(sizeKey);
      if (sized) sized.count += 1;
      else bySize.set(sizeKey, { w: laidW, h: laidH, count: 1, circle });

      const parsed = obj.sectionPreset ? parseSectionPreset(obj.sectionPreset) : null;
      const rawW = parsed?.w ?? laidW;
      const rawH = circle ? rawW : (parsed?.h ?? laidH);
      const pieceW = deductT24 ? t24MaterialSizeMm(laidW) : laidW;
      const pieceH = circle ? pieceW : deductT24 ? t24MaterialSizeMm(laidH) : laidH;
      const nomW = deductT24 ? t24MaterialSizeMm(rawW) : rawW;
      const nomH = circle ? nomW : deductT24 ? t24MaterialSizeMm(rawH) : rawH;
      const panelKey = obj.sectionPreset ?? (circle ? `d${rawW}` : `${rawW}x${rawH}`);
      const panel = byPanel.get(panelKey);
      const areaMm2 = panelAreaMm2(pieceW, pieceH, circle);
      if (panel) panel.areaMm2 += areaMm2;
      else {
        byPanel.set(panelKey, {
          areaMm2,
          panelMm2: panelAreaMm2(nomW, nomH, circle),
        });
      }
    }
  }

  const sections = [...bySize.values()]
    .sort((a, b) => b.count - a.count || b.w * b.h - a.w * a.h)
    .map((c) => {
      const w = deductT24 ? t24MaterialSizeMm(c.w) : c.w;
      const h = c.circle ? w : deductT24 ? t24MaterialSizeMm(c.h) : c.h;
      return {
        label: c.circle ? `Ø${w}` : `${w}×${h}`,
        count: c.count,
        areaM2: c.count * areaMmToM2(w, h, c.circle),
        circle: c.circle,
      };
    });

  let panelCount = 0;
  for (const group of byPanel.values()) {
    if (group.panelMm2 <= 0 || group.areaMm2 <= 0) continue;
    const whole = Math.ceil(group.areaMm2 / group.panelMm2 - 1e-9);
    panelCount += Math.ceil(whole * PANEL_WASTE_FACTOR - 1e-9);
  }

  return {
    sections,
    sectionCount: sections.reduce((n, s) => n + s.count, 0),
    sectionAreaM2: sections.reduce((n, s) => n + s.areaM2, 0),
    panelCount,
  };
}

export function calcSuspensionSystem(
  layers: Layer[],
  layout: MaterialLayout,
): SuspensionCalc {
  const figures = sumFigurePlan(layers);

  if (!isT24MaterialReady(layers, layout)) {
    return {
      figureCount: figures.figureCount,
      sections: [],
      sectionCount: 0,
      sectionAreaM2: 0,
      panelCount: 0,
      grid:
        figures.figureCount > 0
          ? {
              mainRunnerM: 0,
              crossRunnerM: 0,
              wallAngleM: 0,
              hangers: 0,
            }
          : null,
    };
  }

  let mainMm = 0;
  let crossMm = 0;
  let hangerCount = 0;
  for (const { measured } of measureT24Grids(layers, layout)) {
    mainMm += measured.mainMm;
    crossMm += measured.crossMm;
    for (const seg of measured.mainSegs) {
      hangerCount += hangerOffsetsMm(seg.bMm - seg.aMm).length;
    }
  }

  const material = collectMaterial(layers, true);
  return {
    figureCount: figures.figureCount,
    sections: material.sections,
    sectionCount: material.sectionCount,
    sectionAreaM2: material.sectionAreaM2,
    panelCount: material.panelCount,
    grid:
      figures.figureCount > 0
        ? {
            mainRunnerM: mainMm / 1000,
            crossRunnerM: crossMm / 1000,
            wallAngleM: figures.perimeterMm / 1000,
            hangers: hangerCount,
          }
        : null,
  };
}

export type SoloCalc = {
  figureCount: number;
  sections: SuspensionSectionLine[];
  sectionCount: number;
  /** Whole material panels from laid section area, plus 5% waste, rounded up. */
  panelCount: number;
  /** Mounting fasteners, summed over every laid section. */
  fastenerCount: number;
};

const SOLO_CIRCLE_RING = 0.5;

function nearPanelSize(value: number, target: number): boolean {
  return Math.abs(value - target) <= SIZE_EPS_MM;
}

function soloPanelSize(
  obj: Extract<CanvasObject, { type: 'rect' | 'ellipse' }>,
): { w: number; h: number; circle: boolean } {
  const circle = obj.type === 'ellipse';
  const parsed = obj.sectionPreset ? parseSectionPreset(obj.sectionPreset) : null;
  const w = parsed?.w ?? obj.sizeMm?.w ?? 0;
  const h = circle ? w : (parsed?.h ?? obj.sizeMm?.h ?? 0);
  return { w, h, circle };
}

/** Fasteners per panel: 1200×600 → 6, 600×600 → 4, Ø800 → 3, Ø1180 → 4. */
function soloFastenerCount(
  obj: Extract<CanvasObject, { type: 'rect' | 'ellipse' }>,
): number {
  const size = soloPanelSize(obj);
  if (size.circle) {
    if (nearPanelSize(size.w, 800)) return 3;
    if (nearPanelSize(size.w, 1180)) return 4;
    return size.w <= 800 ? 3 : 4;
  }
  const long = Math.max(size.w, size.h);
  const short = Math.min(size.w, size.h);
  if (nearPanelSize(long, 1200) && nearPanelSize(short, 600)) return 6;
  if (nearPanelSize(size.w, 600) && nearPanelSize(size.h, 600)) return 4;
  return long > 600 ? 6 : 4;
}

function soloFastenerPoints(
  obj: Extract<CanvasObject, { type: 'rect' | 'ellipse' }>,
): Point[] {
  const count = soloFastenerCount(obj);
  if (count <= 0 || obj.w <= 0 || obj.h <= 0) return [];

  if (obj.type === 'ellipse') {
    const cx = obj.x + obj.w / 2;
    const cy = obj.y + obj.h / 2;
    const rx = (obj.w / 2) * SOLO_CIRCLE_RING;
    const ry = (obj.h / 2) * SOLO_CIRCLE_RING;
    return Array.from({ length: count }, (_, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / count;
      return {
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
      };
    });
  }

  const cols = count === 6 ? (obj.w >= obj.h ? 3 : 2) : 2;
  const rows = count / cols;
  const points: Point[] = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      points.push({
        x: obj.x + ((col + 0.5) / cols) * obj.w,
        y: obj.y + ((row + 0.5) / rows) * obj.h,
      });
    }
  }
  return points;
}

/** Evenly spaced SOLO fasteners on standard laid sections. */
export function collectSoloFasteners(layers: Layer[]): Point[] {
  if (!isSoloMaterialReady(layers)) return [];
  const points: Point[] = [];
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (
        (obj.type !== 'rect' && obj.type !== 'ellipse') ||
        !obj.section
      ) {
        continue;
      }
      const parent = sectionParent(layers, obj.parentId);
      const next = soloFastenerPoints(obj);
      if (!parent || parent.type === 'rect') {
        points.push(...next);
        continue;
      }
      points.push(...next.filter((point) => pointInsideShape(parent, point)));
    }
  }
  return points;
}

/** SOLO panels use the laid section sizes and ignore gaps and insets. */
export function calcSoloPanels(layers: Layer[]): SoloCalc {
  const figures = sumFigurePlan(layers);
  if (!isSoloMaterialReady(layers)) {
    return {
      figureCount: figures.figureCount,
      sections: [],
      sectionCount: 0,
      panelCount: 0,
      fastenerCount: 0,
    };
  }
  const material = collectMaterial(layers, false);
  return {
    figureCount: figures.figureCount,
    sections: material.sections,
    sectionCount: material.sectionCount,
    panelCount: material.panelCount,
    fastenerCount: collectSoloFasteners(layers).length,
  };
}
