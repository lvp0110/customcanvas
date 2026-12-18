import type { CanvasObject, Layer, Point } from '../types';
import { countSectionsBySize, getObjectBounds } from './draw';
import { findDrawingMmPerPx, pxSizeToMmCalibrated } from './layout';
import { canFillWithSections, isSectionOfParent } from './shapes';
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
  figureAreaM2: number;
  perimeterM: number;
  sections: SuspensionSectionLine[];
  sectionCount: number;
  sectionAreaM2: number;
  /** T-24 applies only when the material is laid without gaps and insets. */
  t24: boolean;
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

/** Подсистема Т-24: материал без зазоров и без отступов. */
export function isT24MaterialLayout(layout: MaterialLayout): boolean {
  return (
    layout.sectionGapXMm <= 0 &&
    layout.sectionGapYMm <= 0 &&
    layout.sectionInsetXMm <= 0 &&
    layout.sectionInsetYMm <= 0
  );
}

type RectMm = { x: number; y: number; w: number; h: number };
type Interval = { a: number; b: number };
type MainRun = { xMm: number; y0: number; y1: number };

/** First hanger offset from the start of the main runner, mm. */
export const HANGER_START_MM = 300;
/** Hanger step along the main runner after the first offset, mm. */
export const HANGER_STEP_MM = 900;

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

/**
 * Length of internal section grid lines.
 * Vertical lines → main runner, horizontal lines → cross runner.
 * Edges that meet the figure outline are excluded.
 */
function measureSectionGridMm(
  parent: CanvasObject,
  sections: RectMm[],
  layers: Layer[],
): { mainMm: number; crossMm: number; mainRuns: MainRun[] } {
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
  ): { total: number; runs: MainRun[] } => {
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
    const runs: MainRun[] = [];
    for (const group of groups) {
      const pos = group.posSum / group.count;
      const kept: Interval[] = [];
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
          if (axis === 'v') kept.push(part);
        }
      }
      if (axis === 'v' && kept.length) {
        runs.push({
          xMm: pos,
          y0: Math.min(...kept.map((p) => p.a)),
          y1: Math.max(...kept.map((p) => p.b)),
        });
      }
    }
    return { total, runs };
  };

  const main = measure(vertical, 'v');
  const cross = measure(horizontal, 'h');
  return {
    mainMm: main.total,
    crossMm: cross.total,
    mainRuns: main.runs,
  };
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

/** Hanger positions on main runners: 300 mm from the start, then every 900 mm. */
export function collectHangerPoints(
  layers: Layer[],
  layout: MaterialLayout,
): Point[] {
  if (!isT24MaterialLayout(layout)) return [];
  const points: Point[] = [];
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (!canFillWithSections(obj)) continue;
      const frame = parentFrame(obj, layers);
      const rects = collectRectSections(layers, obj.id).map((s) =>
        sectionRectMm(s, frame),
      );
      if (!rects.length) continue;
      const { mainRuns } = measureSectionGridMm(obj, rects, layers);
      for (const run of mainRuns) {
        const length = run.y1 - run.y0;
        for (const offset of hangerOffsetsMm(length)) {
          points.push(mmPointToCanvas(run.xMm, run.y0 + offset, frame));
        }
      }
    }
  }
  return points;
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

export function calcSuspensionSystem(
  layers: Layer[],
  layout: MaterialLayout,
): SuspensionCalc {
  const t24 = isT24MaterialLayout(layout);
  let figureCount = 0;
  let figureAreaM2 = 0;
  let perimeterMm = 0;
  let mainMm = 0;
  let crossMm = 0;
  let hangerCount = 0;

  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      const metrics = figureMetrics(obj, layers);
      if (!metrics) continue;
      figureCount += 1;
      figureAreaM2 += metrics.areaM2;
      perimeterMm += metrics.perimeterMm;

      if (!t24) continue;
      const frame = parentFrame(obj, layers);
      const rects = collectRectSections(layers, obj.id).map((s) =>
        sectionRectMm(s, frame),
      );
      if (!rects.length) continue;
      const measured = measureSectionGridMm(obj, rects, layers);
      mainMm += measured.mainMm;
      crossMm += measured.crossMm;
      for (const run of measured.mainRuns) {
        hangerCount += hangerOffsetsMm(run.y1 - run.y0).length;
      }
    }
  }

  const counts = countSectionsBySize(layers);
  const sections: SuspensionSectionLine[] = counts.map((c) => ({
    label: c.circle ? `Ø${c.w}` : `${c.w}×${c.h}`,
    count: c.count,
    areaM2: c.count * areaMmToM2(c.w, c.h, c.circle),
    circle: c.circle,
  }));
  const sectionCount = sections.reduce((n, s) => n + s.count, 0);
  const sectionAreaM2 = sections.reduce((n, s) => n + s.areaM2, 0);
  const perimeterM = perimeterMm / 1000;
  const hangers = hangerCount;

  if (!t24) {
    return {
      figureCount,
      figureAreaM2: 0,
      perimeterM: 0,
      sections: [],
      sectionCount: 0,
      sectionAreaM2: 0,
      t24,
      grid:
        figureCount > 0
          ? {
              mainRunnerM: 0,
              crossRunnerM: 0,
              wallAngleM: 0,
              hangers: 0,
            }
          : null,
    };
  }

  return {
    figureCount,
    figureAreaM2,
    perimeterM,
    sections,
    sectionCount,
    sectionAreaM2,
    t24,
    grid:
      figureCount > 0
        ? {
            mainRunnerM: mainMm / 1000,
            crossRunnerM: crossMm / 1000,
            wallAngleM: perimeterM,
            hangers,
          }
        : null,
  };
}
