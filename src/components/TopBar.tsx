import {
  Download,
  Grid3x3,
  ImagePlus,
  Magnet,
  Redo2,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useRef } from 'react';
import { useCanvas } from '../store/CanvasContext';
import { preloadImage } from '../utils/draw';
import { uid } from '../utils/id';

export function TopBar() {
  const { state, canUndo, canRedo, dispatch, undo, redo } = useCanvas();
  const fileRef = useRef<HTMLInputElement>(null);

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

  const importImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      void preloadImage(src).then((img) => {
        const maxW = state.settings.width * 0.7;
        const maxH = state.settings.height * 0.7;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const id = uid('img');
        dispatch({
          type: 'ADD_OBJECT',
          object: {
            id,
            type: 'image',
            x: (state.settings.width - w) / 2,
            y: (state.settings.height - h) / 2,
            w,
            h,
            src,
          },
        });
        dispatch({ type: 'SET_SELECTED', ids: [id] });
      });
    };
    reader.readAsDataURL(file);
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
        <button
          type="button"
          className="icon-btn"
          title="Импорт изображения"
          onClick={() => fileRef.current?.click()}
        >
          <ImagePlus size={16} />
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) importImage(file);
            e.target.value = '';
          }}
        />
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
