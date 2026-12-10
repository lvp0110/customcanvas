import { useEffect, useMemo, useState } from 'react';
import { Check, Ruler } from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject } from '../types';
import { lengthPxToMmScaled, lineOverlapsImage } from '../utils/layout';
import { roundMm } from '../utils/units';

function lineLengthPx(obj: Extract<CanvasObject, { type: 'line' | 'arrow' }>) {
  return Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
}

export function ScaleByLinePanel() {
  const { state, activeLayer, dispatch } = useCanvas();
  const { selectedIds, tool, layers } = state;

  const [lengthMm, setLengthMm] = useState<number | ''>('');
  const isScaleTool = tool === 'scale';

  const selected = useMemo(() => {
    if (selectedIds.length !== 1) return null;
    return activeLayer.objects.find((o) => o.id === selectedIds[0]) ?? null;
  }, [activeLayer.objects, selectedIds]);

  const selectedCalibrateLine =
    selected &&
    (selected.type === 'line' || selected.type === 'arrow') &&
    selected.calibrate
      ? selected
      : null;

  useEffect(() => {
    if (selectedCalibrateLine) {
      const len =
        selectedCalibrateLine.sizeMm?.w && selectedCalibrateLine.sizeMm.w > 0
          ? selectedCalibrateLine.sizeMm.w
          : lengthPxToMmScaled(
              lineLengthPx(selectedCalibrateLine),
              layers,
              selectedCalibrateLine,
            );
      setLengthMm(roundMm(len));
      return;
    }
    if (!isScaleTool) setLengthMm('');
  }, [selectedCalibrateLine, isScaleTool, selectedIds, layers]);

  const activate = () => {
    dispatch({ type: 'SET_TOOL', tool: 'scale' });
    dispatch({ type: 'SET_SELECTED', ids: [] });
    setLengthMm('');
  };

  const deactivate = () => {
    dispatch({ type: 'SET_TOOL', tool: 'select' });
  };

  const canApply =
    !!selectedCalibrateLine && typeof lengthMm === 'number' && lengthMm > 0;

  const apply = () => {
    if (!selectedCalibrateLine || typeof lengthMm !== 'number') return;
    const len = Math.max(0.1, lengthMm);

    const hasImageUnder = activeLayer.objects.some(
      (o) => o.type === 'image' && lineOverlapsImage(selectedCalibrateLine, o),
    );
    if (!hasImageUnder) {
      alert('Проведите линию поверх загруженного рисунка');
      return;
    }

    dispatch({
      type: 'APPLY_SCALE_CALIBRATION',
      lineId: selectedCalibrateLine.id,
      lengthMm: len,
    });
    setLengthMm('');
  };

  return (
    <section className="panel scale-line-panel">
      <h2 className="panel-title">Подгонка по линии</h2>
      <p className="panel-lead">
        Проведите линию по эталону на рисунке, укажите реальный размер и нажмите
        «Применить» — масштаб сохранится, ручки масштабирования исчезнут.
      </p>

      <button
        type="button"
        className={`shape-kind-btn scale-tool-btn ${isScaleTool ? 'active' : ''}`}
        onClick={() => (isScaleTool ? deactivate() : activate())}
        title="Подгонка по линии"
      >
        <Ruler size={16} />
        <span>{isScaleTool ? 'Режим подгонки включён' : 'Включить подгонку по линии'}</span>
      </button>

      {(isScaleTool || selectedCalibrateLine) && (
        <>
          <div className="field" style={{ marginTop: 12 }}>
            <label>Реальный размер, мм</label>
            <input
              type="number"
              min={0.1}
              step={0.1}
              value={lengthMm}
              placeholder="проведите линию по рисунку"
              onChange={(e) => {
                const v = e.target.value;
                if (v === '') {
                  setLengthMm('');
                  return;
                }
                setLengthMm(Math.max(0.1, Number(v) || 0.1));
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canApply) apply();
              }}
            />
          </div>

          <button
            type="button"
            className="primary-btn scale-apply-btn"
            disabled={!canApply}
            onClick={apply}
          >
            <Check size={16} />
            Применить
          </button>
        </>
      )}
    </section>
  );
}
