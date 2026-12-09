import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Circle, Hexagon, Minus, Ruler, Square, Triangle, ArrowUpRight } from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject, FillStyle, StrokeStyle } from '../types';
import { uid } from '../utils/id';
import { getObjectBounds } from '../utils/draw';
import {
  lengthMmToPxScaled,
  lengthPxToMmScaled,
  lineOverlapsImage,
  naturalSizePx,
} from '../utils/layout';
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

function lineLengthPx(obj: Extract<CanvasObject, { type: 'line' | 'arrow' }>) {
  return Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
}

export function AddShapePanel() {
  const { state, activeLayer, dispatch } = useCanvas();
  const { settings, selectedIds, tool } = state;

  const [kind, setKind] = useState<ShapeKind>('rect');
  const [widthMm, setWidthMm] = useState<number | ''>('');
  const [heightMm, setHeightMm] = useState<number | ''>('');
  const [lineLengthMm, setLineLengthMm] = useState<number | ''>('');
  const [sides, setSides] = useState(6);

  const isLineTool = kind === 'line' || kind === 'arrow';
  const isScaleTool = tool === 'scale';

  const selected = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return activeLayer.objects.find((o) => o.id === selectedIds[0]) ?? null;
  }, [activeLayer.objects, selectedIds]);

  const selectedBounds = selected ? getObjectBounds(selected) : null;
  const selectedIsLine = selected?.type === 'line' || selected?.type === 'arrow';
  const selectedIsCalibrate =
    selectedIsLine && selected && 'calibrate' in selected && !!selected.calibrate;

  // Sync line length field from selection / drawing
  useEffect(() => {
    if (selectedIsLine && selected && (selected.type === 'line' || selected.type === 'arrow')) {
      const len =
        selected.sizeMm?.w && selected.sizeMm.w > 0
          ? selected.sizeMm.w
          : lengthPxToMmScaled(lineLengthPx(selected), state.layers, selected);
      setLineLengthMm(roundMm(len));
      return;
    }
    if (!isLineTool && !isScaleTool) setLineLengthMm('');
  }, [selected, selectedIsLine, isLineTool, isScaleTool, selectedIds, state.layers]);

  const selectKind = (next: ShapeKind) => {
    setKind(next);
    if (next === 'line' || next === 'arrow') {
      dispatch({ type: 'SET_TOOL', tool: next });
      dispatch({ type: 'SET_SELECTED', ids: [] });
    } else {
      dispatch({ type: 'SET_TOOL', tool: 'select' });
    }
  };

  const selectScaleTool = () => {
    dispatch({ type: 'SET_TOOL', tool: 'scale' });
    dispatch({ type: 'SET_SELECTED', ids: [] });
    setLineLengthMm('');
  };

  const buildObject = (): CanvasObject | null => {
    if (widthMm === '' || heightMm === '' || widthMm <= 0 || heightMm <= 0) {
      return null;
    }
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
    if (selected.type === 'line' || selected.type === 'arrow') return;

    const wMm =
      next.wMm ??
      ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.w : pxToMm(selectedBounds.w));
    const hMm =
      next.hMm ??
      ('sizeMm' in selected && selected.sizeMm ? selected.sizeMm.h : pxToMm(selectedBounds.h));
    const { w: nw, h: nh } = naturalSizePx(wMm, hMm);
    const sizeMm = { w: wMm, h: hMm };

    let updated: CanvasObject = selected;

    if (selected.type === 'rect' || selected.type === 'ellipse' || selected.type === 'image') {
      updated = {
        ...selected,
        x: 0,
        y: 0,
        w: nw,
        h: nh,
        ...(selected.type !== 'image' ? { sizeMm } : {}),
      };
    } else if (selected.type === 'polygon') {
      const points =
        selected.points.length === 3
          ? trianglePoints(0, 0, nw, nh)
          : regularPolygon(nw / 2, nh / 2, nw, nh, Math.max(3, selected.points.length));
      updated = { ...selected, points, sizeMm };
    }

    dispatch({ type: 'UPDATE_OBJECT_AND_FIT', id: selected.id, object: updated });
  };

  const updateLineLength = (lengthMm: number) => {
    if (!selected || (selected.type !== 'line' && selected.type !== 'arrow')) return;
    const len = Math.max(0.1, lengthMm);
    setLineLengthMm(roundMm(len));

    // Calibration tool: scale the drawing by the line reference (not the line by the drawing).
    if (selected.calibrate && (selected.type === 'line' || selected.type === 'arrow')) {
      const hasImageUnder = activeLayer.objects.some(
        (o) => o.type === 'image' && lineOverlapsImage(selected, o),
      );
      if (!hasImageUnder) {
        alert('Проведите линию поверх загруженного рисунка');
        return;
      }
      dispatch({ type: 'RESIZE_LINE_WITH_IMAGES', lineId: selected.id, lengthMm: len });
      return;
    }

    // Ordinary line: change length in drawing scale (calibrated if on image).
    const targetPx = lengthMmToPxScaled(len, state.layers, selected);
    const dx = selected.x2 - selected.x1;
    const dy = selected.y2 - selected.y1;
    const current = Math.hypot(dx, dy) || 1;
    const scale = targetPx / current;
    dispatch({
      type: 'UPDATE_OBJECT',
      id: selected.id,
      object: {
        ...selected,
        x2: selected.x1 + dx * scale,
        y2: selected.y1 + dy * scale,
        sizeMm: { w: len, h: 0 },
      },
      pushHistory: true,
    });
  };

  return (
    <section className="panel add-shape-panel">
      <h2 className="panel-title">Добавить фигуру</h2>
      <p className="panel-lead">
        {isScaleTool
          ? 'Подгонка: линия — эталон. Задайте её реальный размер — масштабируется рисунок под линию, пропорции сохраняются.'
          : isLineTool
            ? 'Проведите линию на холсте — направление задаёте вручную, длина появится в поле ниже.'
            : 'Холст на весь экран. Фигура по центру; размер задаётся в мм.'}
      </p>

      <div className="shape-kind-grid">
        {SHAPES.map((s) => (
          <button
            key={s.id}
            type="button"
            className={`shape-kind-btn ${!isScaleTool && (kind === s.id || tool === s.id) ? 'active' : ''}`}
            onClick={() => selectKind(s.id)}
            title={s.label}
          >
            {s.icon}
            <span>{s.label}</span>
          </button>
        ))}
        <button
          type="button"
          className={`shape-kind-btn ${isScaleTool ? 'active' : ''}`}
          onClick={selectScaleTool}
          title="Подгонка по линии"
        >
          <Ruler size={16} />
          <span>Подгонка по линии</span>
        </button>
      </div>

      {isScaleTool || (selectedIsCalibrate && selectedIsLine) ? (
        <div className="field">
          <label>Реальный размер, мм</label>
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={lineLengthMm}
            placeholder="проведите линию по рисунку"
            onChange={(e) => {
              const v = e.target.value;
              if (v === '') {
                setLineLengthMm('');
                return;
              }
              const n = Math.max(0.1, Number(v) || 0.1);
              if (selectedIsCalibrate) updateLineLength(n);
              else setLineLengthMm(n);
            }}
          />
        </div>
      ) : isLineTool ? (
        <div className="field">
          <label>Размер линии, мм</label>
          <input
            type="number"
            min={0.1}
            step={0.1}
            value={lineLengthMm}
            placeholder="нарисуйте на холсте"
            onChange={(e) => {
              const v = e.target.value;
              if (v === '') {
                setLineLengthMm('');
                return;
              }
              const n = Math.max(0.1, Number(v) || 0.1);
              if (selectedIsLine && !selectedIsCalibrate) updateLineLength(n);
              else setLineLengthMm(n);
            }}
          />
        </div>
      ) : (
        <>
          <div className="field">
            <label>Ширина, мм</label>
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
            <label>Высота, мм</label>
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
        </>
      )}

      <p className="panel-lead" style={{ marginTop: 12, marginBottom: 0 }}>
        Область холста: {settings.width}×{settings.height} px (на весь экран)
      </p>

      {selected && selectedBounds && !selectedIsLine && selected.type !== 'image' && (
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
