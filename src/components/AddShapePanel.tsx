import { useMemo, useState, type ReactNode } from 'react';
import { Circle, Hexagon, Minus, Square, Triangle, ArrowUpRight } from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject, FillStyle, StrokeStyle } from '../types';
import { uid } from '../utils/id';
import { getObjectBounds } from '../utils/draw';
import { naturalSizePx } from '../utils/layout';
import { pxToMm, roundMm } from '../utils/units';

const SHAPE_STROKE: StrokeStyle = {
  color: '#000000',
  width: 1,
  opacity: 1,
  lineCap: 'butt',
  lineJoin: 'miter',
  dash: [],
};

const SHAPE_FILL: FillStyle = {
  color: '#000000',
  opacity: 1,
  enabled: false,
};

type ShapeKind = 'rect' | 'ellipse' | 'triangle' | 'polygon' | 'line' | 'arrow';

const SHAPES: { id: ShapeKind; label: string; icon: ReactNode }[] = [
  { id: 'rect', label: 'Прямоугольник', icon: <Square size={16} /> },
  { id: 'ellipse', label: 'Эллипс', icon: <Circle size={16} /> },
  { id: 'triangle', label: 'Треугольник', icon: <Triangle size={16} /> },
  { id: 'polygon', label: 'Многоугольник', icon: <Hexagon size={16} /> },
  { id: 'line', label: 'Линия', icon: <Minus size={16} /> },
  { id: 'arrow', label: 'Стрелка', icon: <ArrowUpRight size={16} /> },
];

function regularPolygon(cx: number, cy: number, w: number, h: number, sides: number) {
  const rx = w / 2;
  const ry = h / 2;
  const points = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / sides;
    points.push({ x: cx + rx * Math.cos(a), y: cy + ry * Math.sin(a) });
  }
  return points;
}

function trianglePoints(x: number, y: number, w: number, h: number) {
  return [
    { x: x + w / 2, y },
    { x: x + w, y: y + h },
    { x: x, y: y + h },
  ];
}

export function AddShapePanel() {
  const { state, activeLayer, dispatch } = useCanvas();
  const { settings, selectedIds } = state;

  const [kind, setKind] = useState<ShapeKind>('rect');
  const [widthMm, setWidthMm] = useState<number | ''>('');
  const [heightMm, setHeightMm] = useState<number | ''>('');
  const [sides, setSides] = useState(6);

  const selected = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return activeLayer.objects.find((o) => o.id === selectedIds[0]) ?? null;
  }, [activeLayer.objects, selectedIds]);

  const selectedBounds = selected ? getObjectBounds(selected) : null;

  const buildObject = (): CanvasObject | null => {
    if (widthMm === '' || heightMm === '' || widthMm <= 0 || heightMm <= 0) {
      return null;
    }
    // Natural size from mm. ADD_OBJECT_AND_FIT scales+centers into the fullscreen canvas.
    const { w, h } = naturalSizePx(widthMm, heightMm);
    const sizeMm = { w: widthMm, h: heightMm };
    const style = { ...SHAPE_STROKE };
    const fillStyle = { ...SHAPE_FILL };

    switch (kind) {
      case 'rect':
        return {
          id: uid('rect'),
          type: 'rect',
          x: 0,
          y: 0,
          w,
          h,
          style,
          fill: fillStyle,
          sizeMm,
        };
      case 'ellipse':
        return {
          id: uid('ellipse'),
          type: 'ellipse',
          x: 0,
          y: 0,
          w,
          h,
          style,
          fill: fillStyle,
          sizeMm,
        };
      case 'triangle':
        return {
          id: uid('poly'),
          type: 'polygon',
          points: trianglePoints(0, 0, w, h),
          style,
          fill: fillStyle,
          closed: true,
          sizeMm,
        };
      case 'polygon':
        return {
          id: uid('poly'),
          type: 'polygon',
          points: regularPolygon(w / 2, h / 2, w, h, Math.max(3, sides)),
          style,
          fill: fillStyle,
          closed: true,
          sizeMm,
        };
      case 'line':
        return {
          id: uid('line'),
          type: 'line',
          x1: 0,
          y1: 0,
          x2: w,
          y2: h,
          style,
          sizeMm,
        };
      case 'arrow':
        return {
          id: uid('arrow'),
          type: 'arrow',
          x1: 0,
          y1: 0,
          x2: w,
          y2: h,
          style,
          sizeMm,
        };
      default:
        return null;
    }
  };

  const addShape = () => {
    if (activeLayer.locked) {
      alert('Активный слой заблокирован');
      return;
    }
    if (widthMm === '' || heightMm === '') {
      alert('Укажите ширину и высоту');
      return;
    }
    const object = buildObject();
    if (!object) return;
    dispatch({ type: 'ADD_OBJECT_AND_FIT', object });
  };

  const updateSelectedSizeMm = (next: { wMm?: number; hMm?: number }) => {
    if (!selected || !selectedBounds) return;

    const wMm = next.wMm ?? ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.w : pxToMm(selectedBounds.w));
    const hMm = next.hMm ?? ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.h : pxToMm(selectedBounds.h));
    const { w: nw, h: nh } = naturalSizePx(wMm, hMm);
    const sizeMm = { w: wMm, h: hMm };

    let updated: CanvasObject = selected;

    if (selected.type === 'rect' || selected.type === 'ellipse' || selected.type === 'image') {
      updated = { ...selected, x: 0, y: 0, w: nw, h: nh, ...(selected.type !== 'image' ? { sizeMm } : {}) };
    } else if (selected.type === 'line' || selected.type === 'arrow') {
      updated = { ...selected, x1: 0, y1: 0, x2: nw, y2: nh, sizeMm };
    } else if (selected.type === 'polygon') {
      const points =
        selected.points.length === 3
          ? trianglePoints(0, 0, nw, nh)
          : regularPolygon(nw / 2, nh / 2, nw, nh, Math.max(3, selected.points.length));
      updated = { ...selected, points, sizeMm };
    }

    dispatch({ type: 'UPDATE_OBJECT_AND_FIT', id: selected.id, object: updated });
  };

  return (
    <section className="panel add-shape-panel">
      <h2 className="panel-title">Добавить фигуру</h2>
      <p className="panel-lead">
        Холст на весь экран. Фигура по центру и всегда влезает в окно; размер задаётся в мм.
      </p>

      <div className="shape-kind-grid">
        {SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`shape-kind-btn ${kind === s.id ? 'active' : ''}`}
            onClick={() => setKind(s.id)}
            title={s.label}
          >
            {s.icon}
            <span>{s.label}</span>
          </button>
        ))}
      </div>

      <div className="field">
        <label>{kind === 'line' || kind === 'arrow' ? 'ΔX, мм' : 'Ширина, мм'}</label>
        <input
          type="number"
          min={0.1}
          step={0.1}
          value={widthMm}
          placeholder="мм"
          onChange={(e) => {
            const v = e.target.value;
            setWidthMm(v === '' ? '' : Math.max(0.1, Number(v) || 0.1));
          }}
        />
      </div>
      <div className="field">
        <label>{kind === 'line' || kind === 'arrow' ? 'ΔY, мм' : 'Высота, мм'}</label>
        <input
          type="number"
          min={0.1}
          step={0.1}
          value={heightMm}
          placeholder="мм"
          onChange={(e) => {
            const v = e.target.value;
            setHeightMm(v === '' ? '' : Math.max(0.1, Number(v) || 0.1));
          }}
        />
      </div>

      {kind === 'polygon' && (
        <div className="field">
          <label>Число сторон: {sides}</label>
          <input
            type="range"
            min={3}
            max={12}
            value={sides}
            onChange={(e) => setSides(Number(e.target.value))}
          />
        </div>
      )}

      <button type="button" className="primary-btn" onClick={addShape}>
        Добавить на холст
      </button>

      <p className="panel-lead" style={{ marginTop: 12, marginBottom: 0 }}>
        Область холста: {settings.width}×{settings.height} px (на весь экран)
      </p>

      {selected && selectedBounds && (
        <>
          <h2 className="panel-title spaced">Размер выделенного</h2>
          <div className="field">
            <label>Ширина, мм</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={
                'sizeMm' in selected && selected.sizeMm
                  ? roundMm(selected.sizeMm.w)
                  : roundMm(pxToMm(selectedBounds.w)) || 0.1
              }
              onChange={(e) =>
                updateSelectedSizeMm({ wMm: Math.max(0.1, Number(e.target.value) || 0.1) })
              }
            />
          </div>
          <div className="field">
            <label>Высота, мм</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={
                'sizeMm' in selected && selected.sizeMm
                  ? roundMm(selected.sizeMm.h)
                  : roundMm(pxToMm(selectedBounds.h)) || 0.1
              }
              onChange={(e) =>
                updateSelectedSizeMm({ hMm: Math.max(0.1, Number(e.target.value) || 0.1) })
              }
            />
          </div>
        </>
      )}
    </section>
  );
}
