import type { CanvasObject, FillStyle, Layer, Point, StrokeStyle } from '../types';
import {
  formatAreaM2,
  formatLengthMm,
  formatMm,
  formatSizeMm,
} from './units';

export function applyStroke(ctx: CanvasRenderingContext2D, style: StrokeStyle) {
  ctx.strokeStyle = style.color;
  ctx.lineWidth = style.width;
  ctx.globalAlpha = style.opacity;
  ctx.lineCap = style.lineCap;
  ctx.lineJoin = style.lineJoin;
  ctx.setLineDash(style.dash);
}

export function applyFill(ctx: CanvasRenderingContext2D, fill: FillStyle) {
  ctx.fillStyle = fill.color;
  ctx.globalAlpha = fill.opacity;
}

export function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  size: number,
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  ctx.beginPath();
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - size * Math.cos(angle - Math.PI / 6),
    y2 - size * Math.sin(angle - Math.PI / 6),
  );
  ctx.moveTo(x2, y2);
  ctx.lineTo(
    x2 - size * Math.cos(angle + Math.PI / 6),
    y2 - size * Math.sin(angle + Math.PI / 6),
  );
  ctx.stroke();
}

export function drawObject(ctx: CanvasRenderingContext2D, obj: CanvasObject) {
  ctx.save();

  switch (obj.type) {
    case 'path': {
      if (obj.points.length < 2) break;
      applyStroke(ctx, obj.style);
      if (obj.erase) {
        ctx.globalCompositeOperation = 'destination-out';
      } else if (obj.soft) {
        ctx.shadowColor = obj.style.color;
        ctx.shadowBlur = obj.style.width * 1.5;
      }
      ctx.beginPath();
      ctx.moveTo(obj.points[0].x, obj.points[0].y);
      for (let i = 1; i < obj.points.length; i++) {
        const prev = obj.points[i - 1];
        const cur = obj.points[i];
        const midX = (prev.x + cur.x) / 2;
        const midY = (prev.y + cur.y) / 2;
        ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
      }
      const last = obj.points[obj.points.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
      break;
    }
    case 'line': {
      applyStroke(ctx, obj.style);
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      break;
    }
    case 'arrow': {
      applyStroke(ctx, obj.style);
      ctx.beginPath();
      ctx.moveTo(obj.x1, obj.y1);
      ctx.lineTo(obj.x2, obj.y2);
      ctx.stroke();
      drawArrowHead(ctx, obj.x1, obj.y1, obj.x2, obj.y2, Math.max(12, obj.style.width * 4));
      break;
    }
    case 'rect': {
      if (obj.fill.enabled) {
        applyFill(ctx, obj.fill);
        ctx.fillRect(obj.x, obj.y, obj.w, obj.h);
      }
      applyStroke(ctx, obj.style);
      ctx.strokeRect(obj.x, obj.y, obj.w, obj.h);
      break;
    }
    case 'ellipse': {
      const cx = obj.x + obj.w / 2;
      const cy = obj.y + obj.h / 2;
      const rx = Math.abs(obj.w / 2);
      const ry = Math.abs(obj.h / 2);
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx || 0.1, ry || 0.1, 0, 0, Math.PI * 2);
      if (obj.fill.enabled) {
        applyFill(ctx, obj.fill);
        ctx.fill();
      }
      applyStroke(ctx, obj.style);
      ctx.stroke();
      break;
    }
    case 'polygon': {
      if (obj.points.length < 2) break;
      ctx.beginPath();
      ctx.moveTo(obj.points[0].x, obj.points[0].y);
      for (let i = 1; i < obj.points.length; i++) {
        ctx.lineTo(obj.points[i].x, obj.points[i].y);
      }
      if (obj.closed) ctx.closePath();
      if (obj.fill.enabled && obj.closed) {
        applyFill(ctx, obj.fill);
        ctx.fill();
      }
      applyStroke(ctx, obj.style);
      ctx.stroke();
      break;
    }
    case 'text': {
      ctx.font = `${obj.fontSize}px ${obj.fontFamily}`;
      ctx.textBaseline = 'top';
      if (obj.fill.enabled) {
        applyFill(ctx, obj.fill);
        ctx.fillText(obj.text, obj.x, obj.y);
      } else {
        applyStroke(ctx, obj.style);
        ctx.strokeText(obj.text, obj.x, obj.y);
      }
      break;
    }
    case 'image': {
      if (obj.visible === false) break;
      const img = imageCache.get(obj.src);
      if (img?.complete) {
        ctx.globalAlpha = 1;
        ctx.drawImage(img, obj.x, obj.y, obj.w, obj.h);
      }
      break;
    }
  }

  ctx.restore();
}

const imageCache = new Map<string, HTMLImageElement>();

export function preloadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached?.complete) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      imageCache.set(src, img);
      resolve(img);
    };
    img.onerror = reject;
    img.src = src;
    imageCache.set(src, img);
  });
}

export function drawLayer(ctx: CanvasRenderingContext2D, layer: Layer) {
  if (!layer.visible) return;
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  for (const obj of layer.objects) {
    drawObject(ctx, obj);
  }
  ctx.restore();
}

export function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  size: number,
  dark = false,
) {
  ctx.save();
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= width; x += size) {
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, height);
  }
  for (let y = 0; y <= height; y += size) {
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(width, y + 0.5);
  }
  ctx.stroke();
  ctx.restore();
}

export function formatSizeLabel(w: number, h: number): string {
  return formatSizeMm(w, h);
}

export function drawSizeLabel(
  ctx: CanvasRenderingContext2D,
  obj: CanvasObject,
  zoom = 1,
) {
  if (obj.type === 'path' && obj.erase) return;
  // Section cells: no individual size labels.
  if ((obj.type === 'rect' || obj.type === 'ellipse') && obj.section) return;
  // Room figures show area and perimeter in the canvas badge, not a size label.
  if (obj.type === 'rect' || obj.type === 'ellipse' || obj.type === 'polygon') return;

  const b = getObjectBounds(obj);
  if (!Number.isFinite(b.w) || !Number.isFinite(b.h)) return;

  const declared = 'sizeMm' in obj ? obj.sizeMm : undefined;
  const label = (() => {
    if (obj.type === 'line' || obj.type === 'arrow') {
      if (declared && declared.w > 0) return `${formatMm(declared.w)} мм`;
      return formatLengthMm(Math.hypot(b.w, b.h));
    }
    if (declared && declared.w > 0 && declared.h > 0) {
      return `${formatMm(declared.w)} × ${formatMm(declared.h)} мм`;
    }
    return formatSizeLabel(Math.max(b.w, 1), Math.max(b.h, 1));
  })();

  const fontSize = Math.max(11, 12 / zoom);
  ctx.save();
  ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const tx = b.x + b.w / 2;
  let ty = b.y - 6;
  const metrics = ctx.measureText(label);
  const padX = 6;
  const padY = 3;
  const boxW = metrics.width + padX * 2;
  const boxH = fontSize + padY * 2;
  // Keep label on canvas if shape is near the top edge
  if (ty - boxH < 4) ty = b.y + b.h + boxH + 4;
  const boxX = tx - boxW / 2;
  const boxY = ty - boxH;

  ctx.fillStyle = 'rgba(31, 42, 34, 0.88)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 4);
  ctx.fill();
  ctx.fillStyle = '#f4f7f4';
  ctx.fillText(label, tx, ty - padY);
  ctx.restore();
}

export function countSectionsBySize(
  layers: { objects: CanvasObject[]; visible?: boolean }[],
): Array<{ w: number; h: number; count: number; circle: boolean }> {
  const map = new Map<string, { w: number; h: number; count: number; circle: boolean }>();
  for (const layer of layers) {
    if (layer.visible === false) continue;
    for (const obj of layer.objects) {
      if (
        (obj.type !== 'rect' && obj.type !== 'ellipse') ||
        !obj.section ||
        !obj.sizeMm
      ) {
        continue;
      }
      const w = obj.sizeMm.w;
      const h = obj.sizeMm.h;
      if (w <= 0 || h <= 0) continue;
      const circle = obj.type === 'ellipse';
      const key = circle ? `d${w}` : `${w}×${h}`;
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { w, h, count: 1, circle });
    }
  }
  return [...map.values()].sort((a, b) => b.count - a.count || b.w * b.h - a.w * a.h);
}

const MAIN_RUNNER_COLOR = '#1d4ed8';
const CROSS_RUNNER_COLOR = '#c2410c';

/** T-24 runners: main and cross in different colors. */
export function drawRunnerLines(
  ctx: CanvasRenderingContext2D,
  main: { x1: number; y1: number; x2: number; y2: number }[],
  cross: { x1: number; y1: number; x2: number; y2: number }[],
) {
  if (!main.length && !cross.length) return;
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineWidth = 2.5;
  const stroke = (
    lines: { x1: number; y1: number; x2: number; y2: number }[],
    color: string,
  ) => {
    ctx.strokeStyle = color;
    ctx.beginPath();
    for (const line of lines) {
      ctx.moveTo(line.x1, line.y1);
      ctx.lineTo(line.x2, line.y2);
    }
    ctx.stroke();
  };
  stroke(cross, CROSS_RUNNER_COLOR);
  stroke(main, MAIN_RUNNER_COLOR);
  ctx.restore();
}

/** Schematic hanger marks on main runners. */
export function drawHangerPoints(
  ctx: CanvasRenderingContext2D,
  points: { x: number; y: number }[],
) {
  if (!points.length) return;
  ctx.save();
  for (const p of points) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
    ctx.fillStyle = '#e11d2e';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
  }
  ctx.restore();
}

/** Canvas badge: room figure area and perimeter only. */
export function drawFigurePlanMetrics(
  ctx: CanvasRenderingContext2D,
  metrics: { areaM2: number; perimeterM: number } | null,
  canvasW: number,
) {
  if (!metrics) return;

  const lines = [
    `Площадь: ${formatAreaM2(metrics.areaM2)} м²`,
    `Периметр: ${formatAreaM2(metrics.perimeterM)} м`,
  ];
  const fontSize = 12;
  const padX = 12;
  const padY = 10;
  const lineGap = 4;

  ctx.save();
  ctx.font = `600 ${fontSize}px "DM Sans", sans-serif`;
  let maxText = 0;
  for (const line of lines) {
    maxText = Math.max(maxText, ctx.measureText(line).width);
  }

  const boxW = maxText + padX * 2;
  const boxH = padY * 2 + lines.length * fontSize + (lines.length - 1) * lineGap;
  const boxX = Math.max(12, canvasW - boxW - 12);
  const boxY = 12;

  ctx.fillStyle = 'rgba(31, 42, 34, 0.9)';
  ctx.beginPath();
  ctx.roundRect(boxX, boxY, boxW, boxH, 8);
  ctx.fill();

  ctx.fillStyle = '#f4f7f4';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  let ty = boxY + padY;
  for (const line of lines) {
    ctx.fillText(line, boxX + padX, ty);
    ty += fontSize + lineGap;
  }
  ctx.restore();
}

/** Scale and clamp so the shape always fits inside the canvas. */
export function fitRectToCanvas(
  x: number,
  y: number,
  w: number,
  h: number,
  canvasW: number,
  canvasH: number,
  padding = 24,
): { x: number; y: number; w: number; h: number } {
  const maxW = Math.max(1, canvasW - padding * 2);
  const maxH = Math.max(1, canvasH - padding * 2);
  let nw = Math.max(1, w);
  let nh = Math.max(1, h);
  const scale = Math.min(1, maxW / nw, maxH / nh);
  nw = Math.max(1, Math.round(nw * scale));
  nh = Math.max(1, Math.round(nh * scale));
  let nx = x;
  let ny = y;
  nx = Math.min(Math.max(padding, nx), canvasW - padding - nw);
  ny = Math.min(Math.max(padding, ny), canvasH - padding - nh);
  if (nx + nw > canvasW - padding) nx = Math.max(padding, canvasW - padding - nw);
  if (ny + nh > canvasH - padding) ny = Math.max(padding, canvasH - padding - nh);
  return { x: Math.round(nx), y: Math.round(ny), w: nw, h: nh };
}

export function getObjectBounds(obj: CanvasObject): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  switch (obj.type) {
    case 'path':
    case 'polygon': {
      const xs = obj.points.map((p) => p.x);
      const ys = obj.points.map((p) => p.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    case 'line':
    case 'arrow': {
      const minX = Math.min(obj.x1, obj.x2);
      const maxX = Math.max(obj.x1, obj.x2);
      const minY = Math.min(obj.y1, obj.y2);
      const maxY = Math.max(obj.y1, obj.y2);
      return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    }
    case 'rect':
    case 'ellipse':
    case 'image': {
      return {
        x: Math.min(obj.x, obj.x + obj.w),
        y: Math.min(obj.y, obj.y + obj.h),
        w: Math.abs(obj.w),
        h: Math.abs(obj.h),
      };
    }
    case 'text': {
      const approxW = obj.text.length * obj.fontSize * 0.55;
      return { x: obj.x, y: obj.y, w: approxW, h: obj.fontSize * 1.2 };
    }
  }
}

export function hitTest(obj: CanvasObject, point: Point, padding = 6): boolean {
  if (obj.type === 'image' && obj.visible === false) return false;
  const b = getObjectBounds(obj);
  return (
    point.x >= b.x - padding &&
    point.x <= b.x + b.w + padding &&
    point.y >= b.y - padding &&
    point.y <= b.y + b.h + padding
  );
}

export type ResizeHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLE_SIZE = 10;

export function getResizeHandles(b: { x: number; y: number; w: number; h: number }): Record<
  ResizeHandle,
  Point
> {
  const cx = b.x + b.w / 2;
  const cy = b.y + b.h / 2;
  return {
    nw: { x: b.x, y: b.y },
    n: { x: cx, y: b.y },
    ne: { x: b.x + b.w, y: b.y },
    e: { x: b.x + b.w, y: cy },
    se: { x: b.x + b.w, y: b.y + b.h },
    s: { x: cx, y: b.y + b.h },
    sw: { x: b.x, y: b.y + b.h },
    w: { x: b.x, y: cy },
  };
}

export function hitResizeHandle(
  b: { x: number; y: number; w: number; h: number },
  point: Point,
  size = HANDLE_SIZE,
): ResizeHandle | null {
  const handles = getResizeHandles(b);
  const half = size / 2 + 2;
  for (const [name, p] of Object.entries(handles) as Array<[ResizeHandle, Point]>) {
    if (
      point.x >= p.x - half &&
      point.x <= p.x + half &&
      point.y >= p.y - half &&
      point.y <= p.y + half
    ) {
      return name;
    }
  }
  return null;
}

export function drawResizeHandles(
  ctx: CanvasRenderingContext2D,
  b: { x: number; y: number; w: number; h: number },
) {
  const handles = getResizeHandles(b);
  const size = HANDLE_SIZE;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#2563eb';
  ctx.fillStyle = '#ffffff';
  for (const p of Object.values(handles)) {
    ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
    ctx.strokeRect(p.x - size / 2, p.y - size / 2, size, size);
  }
  ctx.restore();
}

export function resizeImageByHandle(
  img: Extract<CanvasObject, { type: 'image' }>,
  handle: ResizeHandle,
  point: Point,
  start: { x: number; y: number; w: number; h: number },
  keepAspect = true,
): Extract<CanvasObject, { type: 'image' }> {
  const minSize = 20;
  let { x, y, w, h } = start;
  const aspect = start.w / Math.max(1, start.h);
  const right = start.x + start.w;
  const bottom = start.y + start.h;

  switch (handle) {
    case 'nw': {
      const nx = Math.min(point.x, right - minSize);
      const ny = Math.min(point.y, bottom - minSize);
      w = right - nx;
      h = bottom - ny;
      if (keepAspect) {
        if (w / h > aspect) h = w / aspect;
        else w = h * aspect;
        x = right - w;
        y = bottom - h;
      } else {
        x = nx;
        y = ny;
      }
      break;
    }
    case 'ne': {
      const ny = Math.min(point.y, bottom - minSize);
      w = Math.max(minSize, point.x - start.x);
      h = bottom - ny;
      if (keepAspect) {
        if (w / h > aspect) h = w / aspect;
        else w = h * aspect;
        y = bottom - h;
      } else {
        y = ny;
      }
      x = start.x;
      break;
    }
    case 'sw': {
      const nx = Math.min(point.x, right - minSize);
      w = right - nx;
      h = Math.max(minSize, point.y - start.y);
      if (keepAspect) {
        if (w / h > aspect) h = w / aspect;
        else w = h * aspect;
        x = right - w;
      } else {
        x = nx;
      }
      y = start.y;
      break;
    }
    case 'se': {
      w = Math.max(minSize, point.x - start.x);
      h = Math.max(minSize, point.y - start.y);
      if (keepAspect) {
        if (w / h > aspect) h = w / aspect;
        else w = h * aspect;
      }
      x = start.x;
      y = start.y;
      break;
    }
    case 'n': {
      const ny = Math.min(point.y, bottom - minSize);
      h = bottom - ny;
      if (keepAspect) {
        w = h * aspect;
        x = start.x + (start.w - w) / 2;
      } else {
        x = start.x;
        w = start.w;
      }
      y = bottom - h;
      break;
    }
    case 's': {
      h = Math.max(minSize, point.y - start.y);
      if (keepAspect) {
        w = h * aspect;
        x = start.x + (start.w - w) / 2;
      } else {
        x = start.x;
        w = start.w;
      }
      y = start.y;
      break;
    }
    case 'w': {
      const nx = Math.min(point.x, right - minSize);
      w = right - nx;
      if (keepAspect) {
        h = w / aspect;
        y = start.y + (start.h - h) / 2;
      } else {
        y = start.y;
        h = start.h;
      }
      x = right - w;
      break;
    }
    case 'e': {
      w = Math.max(minSize, point.x - start.x);
      if (keepAspect) {
        h = w / aspect;
        y = start.y + (start.h - h) / 2;
      } else {
        y = start.y;
        h = start.h;
      }
      x = start.x;
      break;
    }
  }

  return { ...img, x, y, w: Math.max(minSize, w), h: Math.max(minSize, h) };
}

export function handleCursor(handle: ResizeHandle | null): string {
  switch (handle) {
    case 'nw':
    case 'se':
      return 'nwse-resize';
    case 'ne':
    case 'sw':
      return 'nesw-resize';
    case 'n':
    case 's':
      return 'ns-resize';
    case 'e':
    case 'w':
      return 'ew-resize';
    default:
      return 'default';
  }
}

export function moveObject(obj: CanvasObject, dx: number, dy: number): CanvasObject {
  switch (obj.type) {
    case 'path':
    case 'polygon':
      return {
        ...obj,
        points: obj.points.map((p) => ({ x: p.x + dx, y: p.y + dy })),
      };
    case 'line':
    case 'arrow':
      return { ...obj, x1: obj.x1 + dx, y1: obj.y1 + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
    case 'rect':
    case 'ellipse':
    case 'image':
      return { ...obj, x: obj.x + dx, y: obj.y + dy };
    case 'text':
      return { ...obj, x: obj.x + dx, y: obj.y + dy };
  }
}

export function snapPoint(point: Point, gridSize: number, enabled: boolean): Point {
  if (!enabled) return point;
  return {
    x: Math.round(point.x / gridSize) * gridSize,
    y: Math.round(point.y / gridSize) * gridSize,
  };
}

/** Canvas-pixel radius for snapping line ends to existing endpoints. */
export const ENDPOINT_SNAP_PX = 14;

/** Collect start/end points of lines and arrows for endpoint snapping. */
export function collectLineEndpoints(
  layers: { objects: CanvasObject[] }[],
  extra: Point[] = [],
): Point[] {
  const pts: Point[] = [...extra];
  for (const layer of layers) {
    for (const obj of layer.objects) {
      if (obj.type === 'line' || obj.type === 'arrow') {
        pts.push({ x: obj.x1, y: obj.y1 }, { x: obj.x2, y: obj.y2 });
      }
    }
  }
  return pts;
}

/** Nearest candidate within threshold, or null. */
export function snapToNearbyPoint(
  point: Point,
  candidates: Point[],
  threshold = ENDPOINT_SNAP_PX,
): Point | null {
  let best: Point | null = null;
  let bestDist = threshold;
  for (const c of candidates) {
    const d = Math.hypot(c.x - point.x, c.y - point.y);
    if (d <= bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

export function drawEndpointSnapHint(
  ctx: CanvasRenderingContext2D,
  point: Point,
  radius = 6,
) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(point.x, point.y, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(47, 111, 78, 0.2)';
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#2f6f4e';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(point.x, point.y, 2, 0, Math.PI * 2);
  ctx.fillStyle = '#2f6f4e';
  ctx.fill();
  ctx.restore();
}

/** Flood-fill on ImageData (RGBA) */
export function floodFill(
  imageData: ImageData,
  startX: number,
  startY: number,
  fillColor: [number, number, number, number],
  tolerance = 32,
) {
  const { width, height, data } = imageData;
  const sx = Math.floor(startX);
  const sy = Math.floor(startY);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return;

  const idx = (sy * width + sx) * 4;
  const target: [number, number, number, number] = [
    data[idx],
    data[idx + 1],
    data[idx + 2],
    data[idx + 3],
  ];

  if (colorsMatch(target, fillColor, 0)) return;

  const stack: Array<[number, number]> = [[sx, sy]];
  const visited = new Uint8Array(width * height);

  while (stack.length) {
    const [x, y] = stack.pop()!;
    const i = y * width + x;
    if (visited[i]) continue;
    visited[i] = 1;

    const p = i * 4;
    const current: [number, number, number, number] = [
      data[p],
      data[p + 1],
      data[p + 2],
      data[p + 3],
    ];
    if (!colorsMatch(current, target, tolerance)) continue;

    data[p] = fillColor[0];
    data[p + 1] = fillColor[1];
    data[p + 2] = fillColor[2];
    data[p + 3] = fillColor[3];

    if (x > 0) stack.push([x - 1, y]);
    if (x < width - 1) stack.push([x + 1, y]);
    if (y > 0) stack.push([x, y - 1]);
    if (y < height - 1) stack.push([x, y + 1]);
  }
}

function colorsMatch(
  a: [number, number, number, number],
  b: [number, number, number, number],
  tolerance: number,
) {
  return (
    Math.abs(a[0] - b[0]) <= tolerance &&
    Math.abs(a[1] - b[1]) <= tolerance &&
    Math.abs(a[2] - b[2]) <= tolerance &&
    Math.abs(a[3] - b[3]) <= tolerance
  );
}

export function hexToRgba(hex: string, opacity: number): [number, number, number, number] {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? h
          .split('')
          .map((c) => c + c)
          .join('')
      : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255, Math.round(opacity * 255)];
}

export function rgbToHex(r: number, g: number, b: number): string {
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
