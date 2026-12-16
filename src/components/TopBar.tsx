import { useEffect, useRef, useState } from 'react';
import {
  Download,
  Grid3x3,
  Magnet,
  Moon,
  Redo2,
  Sun,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import { applyTheme, getStoredTheme, THEME_CANVAS, type Theme } from '../utils/theme';
import { clampZoom, MAX_ZOOM, MIN_ZOOM, zoomViewAt, ZOOM_STEP } from '../utils/view';

export function TopBar() {
  const { state, canUndo, canRedo, dispatch, undo, redo } = useCanvas();
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme());
  const themeReadyRef = useRef(false);

  useEffect(() => {
    applyTheme(theme);
    const { background, ink } = THEME_CANVAS[theme];

    if (!themeReadyRef.current) {
      themeReadyRef.current = true;
      dispatch({ type: 'SET_SETTINGS', patch: { background } });
      dispatch({ type: 'SET_STROKE', patch: { color: ink } });
      return;
    }

    const fromInk = THEME_CANVAS[theme === 'dark' ? 'light' : 'dark'].ink;
    dispatch({ type: 'SET_SETTINGS', patch: { background } });
    dispatch({
      type: 'REMAP_THEME_COLORS',
      fromInk,
      toInk: ink,
    });
  }, [theme, dispatch]);

  const { zoom, offsetX, offsetY } = state.view;
  const { width: canvasW, height: canvasH } = state.settings;

  const applyZoomFactor = (factor: number) => {
    const next = zoomViewAt(
      { zoom, offsetX, offsetY },
      zoom * factor,
      canvasW / 2,
      canvasH / 2,
    );
    dispatch({ type: 'SET_VIEW', patch: next });
  };

  const resetZoom = () => {
    dispatch({ type: 'SET_VIEW', patch: { zoom: 1, offsetX: 0, offsetY: 0 } });
  };

  const exportPng = () => {
    const canvas = document.querySelector('.stage-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `canvas-${Date.now()}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const exportJpeg = () => {
    const canvas = document.querySelector('.stage-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const temp = document.createElement('canvas');
    temp.width = state.settings.width;
    temp.height = state.settings.height;
    const ctx = temp.getContext('2d')!;
    ctx.fillStyle = state.settings.background;
    ctx.fillRect(0, 0, temp.width, temp.height);
    ctx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `canvas-${Date.now()}.jpg`;
    link.href = temp.toDataURL('image/jpeg', 0.92);
    link.click();
  };

  return (
    <header className="topbar">
      <div className="topbar-left">
        <button type="button" className="icon-btn" disabled={!canUndo} onClick={undo} title="Отменить (Ctrl+Z)">
          <Undo2 size={16} />
        </button>
        <button type="button" className="icon-btn" disabled={!canRedo} onClick={redo} title="Повторить (Ctrl+Shift+Z)">
          <Redo2 size={16} />
        </button>
        <div className="sep" />
        <button
          type="button"
          className="icon-btn"
          title="Очистить активный слой"
          onClick={() => {
            if (confirm('Очистить активный слой?')) {
              dispatch({ type: 'CLEAR_ACTIVE_LAYER' });
            }
          }}
        >
          <Trash2 size={16} />
        </button>
      </div>

      <div className="topbar-center">
        <button
          type="button"
          className={`icon-btn ${state.settings.showGrid ? 'active' : ''}`}
          title="Сетка"
          onClick={() =>
            dispatch({ type: 'SET_SETTINGS', patch: { showGrid: !state.settings.showGrid } })
          }
        >
          <Grid3x3 size={16} />
        </button>
        <button
          type="button"
          className={`icon-btn ${state.settings.snapToGrid ? 'active' : ''}`}
          title="Привязка к сетке"
          onClick={() =>
            dispatch({
              type: 'SET_SETTINGS',
              patch: { snapToGrid: !state.settings.snapToGrid },
            })
          }
        >
          <Magnet size={16} />
        </button>
        <div className="sep" />
        <div className="zoom-controls" role="group" aria-label="Масштаб">
          <button
            type="button"
            className="icon-btn"
            title="Уменьшить"
            disabled={zoom <= MIN_ZOOM}
            onClick={() => applyZoomFactor(1 / ZOOM_STEP)}
          >
            <ZoomOut size={16} />
          </button>
          <button
            type="button"
            className="zoom-label"
            title="Сбросить масштаб (100%)"
            onClick={resetZoom}
          >
            {Math.round(clampZoom(zoom) * 100)}%
          </button>
          <button
            type="button"
            className="icon-btn"
            title="Увеличить"
            disabled={zoom >= MAX_ZOOM}
            onClick={() => applyZoomFactor(ZOOM_STEP)}
          >
            <ZoomIn size={16} />
          </button>
        </div>
      </div>

      <div className="topbar-right">
        <div className="theme-toggle" role="group" aria-label="Тема">
          <button
            type="button"
            className={`icon-btn tiny ${theme === 'light' ? 'active' : ''}`}
            title="Светлая тема"
            aria-pressed={theme === 'light'}
            onClick={() => setTheme('light')}
          >
            <Sun size={14} />
          </button>
          <button
            type="button"
            className={`icon-btn tiny ${theme === 'dark' ? 'active' : ''}`}
            title="Тёмная тема"
            aria-pressed={theme === 'dark'}
            onClick={() => setTheme('dark')}
          >
            <Moon size={14} />
          </button>
        </div>
        <div className="sep" />
        <button type="button" className="text-btn" onClick={exportPng}>
          <Download size={14} /> PNG
        </button>
        <button type="button" className="text-btn" onClick={exportJpeg}>
          <Download size={14} /> JPEG
        </button>
      </div>
    </header>
  );
}
