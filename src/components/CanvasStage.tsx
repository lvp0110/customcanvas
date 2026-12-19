import { useCallback, useEffect, useRef, useState } from 'react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject, Point, StrokeStyle, Tool } from '../types';
import {
  collectLineEndpoints,
  drawEndpointSnapHint,
  drawGrid,
  drawLayer,
  drawObject,
  drawResizeHandles,
  drawHangerPoints,
  drawRunnerLines,
  drawFigurePlanMetrics,
  drawSizeLabel,
  getObjectBounds,
  handleCursor,
  hitResizeHandle,
  hitTest,
  preloadImage,
  resizeImageByHandle,
  snapPoint,
  snapToNearbyPoint,
  type ResizeHandle,
} from '../utils/draw';
import { uid } from '../utils/id';
import { lengthPxToMmScaled, pxSizeToMmCalibrated } from '../utils/layout';
import {
  collectFigurePlanMetrics,
  collectSoloFasteners,
  collectT24Overlay,
  isSoloMaterialReady,
  isT24MaterialReady,
} from '../utils/suspension';
import {
  buildShapeFromBounds,
  normalizeRect,
  type DrawShapeKind,
} from '../utils/shapes';
import { roundMm } from '../utils/units';
import { ZOOM_STEP, zoomViewAt } from '../utils/view';

const LINE_STROKE: StrokeStyle = {
  color: '#000000',
  width: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  dash: [],
};

const SHAPE_TOOLS: DrawShapeKind[] = ['rect', 'ellipse', 'triangle', 'polygon'];

function isShapeTool(tool: Tool): tool is DrawShapeKind {
  return SHAPE_TOOLS.includes(tool as DrawShapeKind);
}

function isLineLikeTool(tool: Tool): boolean {
  return tool === 'line' || tool === 'arrow' || tool === 'scale';
}

export function CanvasStage() {
  const { state, activeLayer, dispatch } = useCanvas();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);

  const draggingRef = useRef(false);
  const moveOriginRef = useRef<Point | null>(null);
  const historyPushedRef = useRef(false);
  const resizeHandleRef = useRef<ResizeHandle | null>(null);
  const resizeStartBoundsRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const resizeObjectIdRef = useRef<string | null>(null);
  const drawStartRef = useRef<Point | null>(null);
  const panningRef = useRef(false);
  const panLastRef = useRef<Point | null>(null);
  const spaceDownRef = useRef(false);

  const [pointerInfo, setPointerInfo] = useState({ x: 0, y: 0 });
  const [cursor, setCursor] = useState('default');

  const { settings, selectedIds, layers, tool, polygonSides, stroke, view } = state;
  const darkCanvas = settings.background.toLowerCase() !== '#ffffff';
  const lineStroke: StrokeStyle = { ...LINE_STROKE, color: stroke.color };
  const drawingLine = isLineLikeTool(tool);
  const drawingShape = isShapeTool(tool);
  const drawingAny = drawingLine || drawingShape;
  const isScaleTool = tool === 'scale';

  const selectedImage = (() => {
    if (selectedIds.length !== 1) return null;
    const obj = activeLayer.objects.find((o) => o.id === selectedIds[0]);
    return obj?.type === 'image' ? obj : null;
  })();

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const syncViewport = () => {
      const width = Math.max(200, Math.floor(el.clientWidth));
      const height = Math.max(200, Math.floor(el.clientHeight));
      dispatch({ type: 'SET_CANVAS_VIEWPORT', width, height });
    };

    const ro = new ResizeObserver(syncViewport);
    ro.observe(el);
    syncViewport();
    return () => ro.disconnect();
  }, [dispatch]);

  useEffect(() => {
    setCursor(
      panningRef.current || spaceDownRef.current
        ? 'grab'
        : drawingAny
          ? 'crosshair'
          : 'default',
    );
  }, [drawingAny]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const pivotX = e.clientX - rect.left;
      const pivotY = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
      const next = zoomViewAt(view, view.zoom * factor, pivotX, pivotY);
      dispatch({ type: 'SET_VIEW', patch: next });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [dispatch, view]);

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      const wrap = containerRef.current;
      if (!wrap) return { x: 0, y: 0 };
      const rect = wrap.getBoundingClientRect();
      const zoom = view.zoom || 1;
      const x = (clientX - rect.left - view.offsetX) / zoom;
      const y = (clientY - rect.top - view.offsetY) / zoom;
      return snapPoint({ x, y }, settings.gridSize, settings.snapToGrid);
    },
    [
      settings.gridSize,
      settings.snapToGrid,
      view.zoom,
      view.offsetX,
      view.offsetY,
    ],
  );

  /** Grid snap + snap to existing line endpoints (and optional extra points). */
  const resolveLinePoint = useCallback(
    (clientX: number, clientY: number, extra: Point[] = []) => {
      const raw = screenToCanvas(clientX, clientY);
      const snapped = snapToNearbyPoint(
        raw,
        collectLineEndpoints(layers, extra),
      );
      if (snapped) return { point: snapped, snapped: true as const };
      return { point: raw, snapped: false as const };
    },
    [screenToCanvas, layers],
  );

  const clearOverlay = () => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
  };

  const drawPreview = (obj: CanvasObject, snapAt?: Point | null) => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    const ctx = overlay.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, overlay.width, overlay.height);
    drawObject(ctx, obj);
    drawSizeLabel(ctx, obj, view.zoom);
    if (snapAt) drawEndpointSnapHint(ctx, snapAt);
  };

  const render = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    for (const layer of layers) {
      for (const obj of layer.objects) {
        if (obj.type === 'image') await preloadImage(obj.src).catch(() => undefined);
      }
    }

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = settings.background;
    ctx.fillRect(0, 0, settings.width, settings.height);

    if (settings.showGrid) {
      drawGrid(ctx, settings.width, settings.height, settings.gridSize, darkCanvas);
    }

    for (const layer of layers) {
      drawLayer(ctx, layer);
    }

    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const obj of layer.objects) {
        drawSizeLabel(ctx, obj, view.zoom);
      }
    }

    const materialLayout = {
      sectionGapXMm: state.sectionGapXMm,
      sectionGapYMm: state.sectionGapYMm,
      sectionInsetXMm: state.sectionInsetXMm,
      sectionInsetYMm: state.sectionInsetYMm,
    };
    if (state.suspensionCalcActive && isT24MaterialReady(layers, materialLayout)) {
      const overlay = collectT24Overlay(layers, materialLayout);
      drawRunnerLines(ctx, overlay.main, overlay.cross);
      drawHangerPoints(ctx, overlay.hangers);
    }
    if (state.soloCalcActive && isSoloMaterialReady(layers)) {
      drawHangerPoints(ctx, collectSoloFasteners(layers));
    }
    drawFigurePlanMetrics(ctx, collectFigurePlanMetrics(layers), settings.width);

    if (selectedIds.length) {
      const active = layers.find((l) => l.id === state.activeLayerId);
      if (active) {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (const obj of active.objects) {
          if (!selectedIds.includes(obj.id)) continue;
          if (obj.type === 'image' && obj.visible === false) continue;
          const b = getObjectBounds(obj);
          ctx.strokeRect(b.x, b.y, b.w, b.h);
          if (
            obj.type === 'image' &&
            obj.visible !== false &&
            !obj.locked &&
            selectedIds.length === 1
          ) {
            drawResizeHandles(ctx, b);
          }
        }
        ctx.restore();
      }
    }
  }, [
    layers,
    settings,
    selectedIds,
    state.activeLayerId,
    state.sectionGapXMm,
    state.sectionGapYMm,
    state.sectionInsetXMm,
    state.sectionInsetYMm,
    state.suspensionCalcActive,
    state.soloCalcActive,
    darkCanvas,
    view.zoom,
  ]);

  useEffect(() => {
    void render();
  }, [render]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (e.code === 'Space' && !typing) {
        e.preventDefault();
        spaceDownRef.current = true;
        setCursor('grab');
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'REDO' : 'UNDO' });
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        dispatch({ type: 'REDO' });
      }
      if ((e.key === 'Delete' || e.key === 'Backspace') && !typing) {
        dispatch({ type: 'DELETE_SELECTED' });
      }
      if (e.key === 'Escape') {
        drawStartRef.current = null;
        clearOverlay();
        dispatch({ type: 'SET_SELECTED', ids: [] });
        dispatch({ type: 'SET_TOOL', tool: 'select' });
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceDownRef.current = false;
        if (!panningRef.current) {
          setCursor(drawingAny ? 'crosshair' : 'default');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [dispatch, drawingAny]);

  const onPointerDown = (e: React.PointerEvent) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);

    // Middle mouse or Space+drag: pan the view.
    if (e.button === 1 || spaceDownRef.current) {
      e.preventDefault();
      panningRef.current = true;
      panLastRef.current = { x: e.clientX, y: e.clientY };
      setCursor('grabbing');
      return;
    }

    if (activeLayer.locked) return;

    if (drawingLine) {
      const { point, snapped } = resolveLinePoint(e.clientX, e.clientY);
      drawStartRef.current = point;
      draggingRef.current = true;
      setCursor('crosshair');
      if (snapped) {
        clearOverlay();
        const overlay = overlayRef.current?.getContext('2d');
        if (overlay) drawEndpointSnapHint(overlay, point);
      }
      return;
    }

    const point = screenToCanvas(e.clientX, e.clientY);

    if (drawingShape) {
      drawStartRef.current = point;
      draggingRef.current = true;
      setCursor('crosshair');
      return;
    }

    if (selectedImage && !selectedImage.locked) {
      const b = getObjectBounds(selectedImage);
      const handle = hitResizeHandle(b, point);
      if (handle) {
        resizeHandleRef.current = handle;
        resizeStartBoundsRef.current = { ...b };
        resizeObjectIdRef.current = selectedImage.id;
        historyPushedRef.current = false;
        draggingRef.current = true;
        setCursor(handleCursor(handle));
        return;
      }
    }

    const hit = [...activeLayer.objects].reverse().find((o) => hitTest(o, point));
    if (hit) {
      const ids = e.shiftKey
        ? selectedIds.includes(hit.id)
          ? selectedIds.filter((id) => id !== hit.id)
          : [...selectedIds, hit.id]
        : selectedIds.includes(hit.id)
          ? selectedIds
          : [hit.id];
      dispatch({ type: 'SET_SELECTED', ids });
      moveOriginRef.current = point;
      historyPushedRef.current = false;
      draggingRef.current = true;
      resizeHandleRef.current = null;
      setCursor('move');
    } else {
      dispatch({ type: 'SET_SELECTED', ids: [] });
      setCursor('default');
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (panningRef.current && panLastRef.current) {
      const dx = e.clientX - panLastRef.current.x;
      const dy = e.clientY - panLastRef.current.y;
      panLastRef.current = { x: e.clientX, y: e.clientY };
      dispatch({
        type: 'SET_VIEW',
        patch: {
          offsetX: view.offsetX + dx,
          offsetY: view.offsetY + dy,
        },
      });
      setCursor('grabbing');
      return;
    }

    if (drawingLine) {
      const start = drawStartRef.current;
      // While drawing: also snap end to this line's start (close shape).
      const extra = start ? [{ x: start.x, y: start.y }] : [];
      const { point, snapped } = resolveLinePoint(e.clientX, e.clientY, extra);
      setPointerInfo({ x: Math.round(point.x), y: Math.round(point.y) });

      if (draggingRef.current && start) {
        const lengthPx = Math.hypot(point.x - start.x, point.y - start.y);
        const draft: Extract<CanvasObject, { type: 'line' | 'arrow' }> = {
          id: 'preview',
          type: tool === 'arrow' ? 'arrow' : 'line',
          x1: start.x,
          y1: start.y,
          x2: point.x,
          y2: point.y,
          style: {
            ...lineStroke,
            dash: isScaleTool ? [6, 4] : [],
            color: isScaleTool ? '#b42318' : lineStroke.color,
          },
          calibrate: isScaleTool,
        };
        const lengthMm = roundMm(lengthPxToMmScaled(lengthPx, layers, draft));
        drawPreview(
          { ...draft, sizeMm: { w: lengthMm, h: 0 } },
          snapped ? point : null,
        );
        return;
      }

      // Hover: show snap target before starting a line.
      clearOverlay();
      if (snapped) {
        const overlay = overlayRef.current?.getContext('2d');
        if (overlay) drawEndpointSnapHint(overlay, point);
      }
      setCursor('crosshair');
      return;
    }

    const point = screenToCanvas(e.clientX, e.clientY);
    setPointerInfo({ x: Math.round(point.x), y: Math.round(point.y) });

    if (drawingShape && draggingRef.current && drawStartRef.current) {
      const start = drawStartRef.current;
      const bounds = normalizeRect(start.x, start.y, point.x, point.y);
      if (bounds.w < 1 && bounds.h < 1) return;
      const sizeMm = pxSizeToMmCalibrated(bounds.w, bounds.h, layers);
      const draft = buildShapeFromBounds(tool, bounds, sizeMm, {
        id: 'preview',
        sides: polygonSides,
        stroke: lineStroke,
      });
      drawPreview(draft);
      return;
    }

    if (!draggingRef.current) {
      if (drawingShape) {
        setCursor('crosshair');
        return;
      }
      if (selectedImage && !selectedImage.locked) {
        const handle = hitResizeHandle(getObjectBounds(selectedImage), point);
        setCursor(handle ? handleCursor(handle) : hitTest(selectedImage, point) ? 'move' : 'default');
      } else if (selectedImage?.locked) {
        setCursor(hitTest(selectedImage, point) ? 'move' : 'default');
      } else {
        setCursor('default');
      }
      return;
    }

    if (resizeHandleRef.current && resizeStartBoundsRef.current && resizeObjectIdRef.current) {
      const current = activeLayer.objects.find((o) => o.id === resizeObjectIdRef.current);
      if (current?.type === 'image') {
        const next = resizeImageByHandle(
          current,
          resizeHandleRef.current,
          point,
          resizeStartBoundsRef.current,
          true,
        );
        dispatch({
          type: 'UPDATE_OBJECT',
          id: current.id,
          object: next,
          pushHistory: !historyPushedRef.current,
        });
        historyPushedRef.current = true;
      }
      return;
    }

    if (!moveOriginRef.current || !selectedIds.length) return;
    const dx = point.x - moveOriginRef.current.x;
    const dy = point.y - moveOriginRef.current.y;
    if (dx || dy) {
      dispatch({
        type: 'MOVE_SELECTED',
        dx,
        dy,
        pushHistory: !historyPushedRef.current,
      });
      historyPushedRef.current = true;
      moveOriginRef.current = point;
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    if (panningRef.current) {
      panningRef.current = false;
      panLastRef.current = null;
      setCursor(spaceDownRef.current ? 'grab' : drawingAny ? 'crosshair' : 'default');
      return;
    }

    if (drawingLine && drawStartRef.current) {
      const start = drawStartRef.current;
      const { point } = resolveLinePoint(e.clientX, e.clientY, [
        { x: start.x, y: start.y },
      ]);
      const lengthPx = Math.hypot(point.x - start.x, point.y - start.y);
      clearOverlay();
      drawStartRef.current = null;
      draggingRef.current = false;

      if (lengthPx >= 2) {
        const id = uid(tool === 'arrow' ? 'arrow' : 'line');
        const draft: Extract<CanvasObject, { type: 'line' | 'arrow' }> = {
          id,
          type: tool === 'arrow' ? 'arrow' : 'line',
          x1: start.x,
          y1: start.y,
          x2: point.x,
          y2: point.y,
          style: {
            ...lineStroke,
            dash: isScaleTool ? [6, 4] : [],
            color: isScaleTool ? '#b42318' : lineStroke.color,
          },
          calibrate: isScaleTool,
        };
        const lengthMm = roundMm(lengthPxToMmScaled(lengthPx, layers, draft));
        const object: CanvasObject = {
          ...draft,
          sizeMm: { w: lengthMm, h: 0 },
        };
        dispatch({ type: 'ADD_OBJECT', object });
        dispatch({ type: 'SET_SELECTED', ids: [id] });
      }
      return;
    }

    if (drawingShape && drawStartRef.current) {
      const start = drawStartRef.current;
      const point = screenToCanvas(e.clientX, e.clientY);
      const bounds = normalizeRect(start.x, start.y, point.x, point.y);
      clearOverlay();
      drawStartRef.current = null;
      draggingRef.current = false;

      if (bounds.w >= 2 && bounds.h >= 2) {
        const sizeMm = pxSizeToMmCalibrated(bounds.w, bounds.h, layers);
        const object = buildShapeFromBounds(tool, bounds, sizeMm, {
          sides: polygonSides,
          stroke: lineStroke,
        });
        dispatch({ type: 'ADD_OBJECT', object });
        dispatch({ type: 'SET_SELECTED', ids: [object.id] });
      }
      return;
    }

    draggingRef.current = false;
    moveOriginRef.current = null;
    historyPushedRef.current = false;
    resizeHandleRef.current = null;
    resizeStartBoundsRef.current = null;
    resizeObjectIdRef.current = null;
  };

  const badgeHint = isScaleTool
    ? ' · масштабирование плана'
    : drawingLine
      ? ' · линия · привязка к концам'
      : drawingShape
        ? ' · тяните рамку фигуры'
        : '';

  return (
    <div
      className="stage-wrap stage-wrap-fill"
      ref={containerRef}
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div
        className="stage-scale stage-view"
        style={{
          width: settings.width,
          height: settings.height,
          transform: `translate(${view.offsetX}px, ${view.offsetY}px) scale(${view.zoom})`,
        }}
      >
        <canvas
          ref={canvasRef}
          className="stage-canvas"
          width={settings.width}
          height={settings.height}
        />
        <canvas
          ref={overlayRef}
          className="stage-overlay"
          width={settings.width}
          height={settings.height}
        />
      </div>
      <div className="pointer-badge">
        {pointerInfo.x}, {pointerInfo.y}
        {badgeHint}
        {view.zoom !== 1 ? ` · ${Math.round(view.zoom * 100)}%` : ''}
      </div>
    </div>
  );
}
