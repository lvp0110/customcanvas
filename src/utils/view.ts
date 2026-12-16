export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 4;
export const ZOOM_STEP = 1.15;

export function clampZoom(zoom: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));
}

/** Zoom toward a screen-space pivot (relative to the stage wrap). */
export function zoomViewAt(
  view: { zoom: number; offsetX: number; offsetY: number },
  nextZoom: number,
  pivotX: number,
  pivotY: number,
): { zoom: number; offsetX: number; offsetY: number } {
  const z0 = view.zoom || 1;
  const z1 = clampZoom(nextZoom);
  if (z1 === z0) return view;
  const worldX = (pivotX - view.offsetX) / z0;
  const worldY = (pivotY - view.offsetY) / z0;
  return {
    zoom: z1,
    offsetX: pivotX - worldX * z1,
    offsetY: pivotY - worldY * z1,
  };
}
