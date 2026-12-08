import { useCallback, useEffect, useRef, useState } from 'react';
import { useCanvas } from '../store/CanvasContext';
import type { Point } from '../types';
import {
  drawGrid,
  drawLayer,
  drawSizeLabel,
  getObjectBounds,
  hitTest,
  preloadImage,
  snapPoint,
} from '../utils/draw';

export function CanvasStage() {
  const { state, activeLayer, dispatch } = useCanvas();
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const drawingRef = useRef(false);
  const moveOriginRef = useRef<Point | null>(null);
  const moveHistoryPushedRef = useRef(false);

  const [pointerInfo, setPointerInfo] = useState({ x: 0, y: 0 });

  const { settings, selectedIds, layers } = state;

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

  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      const canvas = canvasRef.current;
      if (!canvas) return { x: 0, y: 0 };
      const rect = canvas.getBoundingClientRect();
      const scaleX = rect.width / settings.width || 1;
      const scaleY = rect.height / settings.height || 1;
      const x = (clientX - rect.left) / scaleX;
      const y = (clientY - rect.top) / scaleY;
      return snapPoint({ x, y }, settings.gridSize, settings.snapToGrid);
    },
    [settings.width, settings.height, settings.gridSize, settings.snapToGrid],
  );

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
      drawGrid(ctx, settings.width, settings.height, settings.gridSize);
    }

    for (const layer of layers) {
      drawLayer(ctx, layer);
    }

    for (const layer of layers) {
      if (!layer.visible) continue;
      for (const obj of layer.objects) {
        drawSizeLabel(ctx, obj, 1);
      }
    }

    if (selectedIds.length) {
      const active = layers.find((l) => l.id === state.activeLayerId);
      if (active) {
        ctx.save();
        ctx.strokeStyle = '#2563eb';
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        for (const obj of active.objects) {
          if (!selectedIds.includes(obj.id)) continue;
          const b = getObjectBounds(obj);
          ctx.strokeRect(b.x - 2, b.y - 2, b.w + 4, b.h + 4);
        }
        ctx.restore();
      }
    }
  }, [layers, settings, selectedIds, state.activeLayerId]);

  useEffect(() => {
    void render();
  }, [render]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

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
        dispatch({ type: 'SET_SELECTED', ids: [] });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dispatch]);

  const onPointerDown = (e: React.PointerEvent) => {
    if (activeLayer.locked) return;
    const point = screenToCanvas(e.clientX, e.clientY);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);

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
      moveHistoryPushedRef.current = false;
      drawingRef.current = true;
    } else {
      dispatch({ type: 'SET_SELECTED', ids: [] });
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const point = screenToCanvas(e.clientX, e.clientY);
    setPointerInfo({ x: Math.round(point.x), y: Math.round(point.y) });

    if (!drawingRef.current || !moveOriginRef.current || !selectedIds.length) return;

    const dx = point.x - moveOriginRef.current.x;
    const dy = point.y - moveOriginRef.current.y;
    if (dx || dy) {
      dispatch({
        type: 'MOVE_SELECTED',
        dx,
        dy,
        pushHistory: !moveHistoryPushedRef.current,
      });
      moveHistoryPushedRef.current = true;
      moveOriginRef.current = point;
    }
  };

  const onPointerUp = () => {
    drawingRef.current = false;
    moveOriginRef.current = null;
    moveHistoryPushedRef.current = false;
  };

  return (
    <div className="stage-wrap stage-wrap-fill" ref={containerRef}>
      <div className="stage-scale stage-scale-fill">
        <canvas
          ref={canvasRef}
          className="stage-canvas"
          width={settings.width}
          height={settings.height}
          style={{ cursor: 'default' }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
        />
      </div>
      <div className="pointer-badge">
        {pointerInfo.x}, {pointerInfo.y}
      </div>
    </div>
  );
}
