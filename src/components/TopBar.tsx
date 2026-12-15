import {
  Download,
  Grid3x3,
  Magnet,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';

export function TopBar() {
  const { state, canUndo, canRedo, dispatch, undo, redo } = useCanvas();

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
      </div>

      <div className="topbar-right">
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
