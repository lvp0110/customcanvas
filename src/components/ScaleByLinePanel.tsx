import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, EyeOff, ImagePlus, Ruler } from 'lucide-react';
import { useCanvas } from '../store/CanvasContext';
import type { CanvasObject } from '../types';
import { preloadImage } from '../utils/draw';
import { uid } from '../utils/id';
import { lengthPxToMmScaled, lineOverlapsImage } from '../utils/layout';
import { roundMm } from '../utils/units';

function lineLengthPx(obj: Extract<CanvasObject, { type: 'line' | 'arrow' }>) {
  return Math.hypot(obj.x2 - obj.x1, obj.y2 - obj.y1);
}

export function ScaleByLinePanel() {
  const { state, activeLayer, dispatch } = useCanvas();
  const { selectedIds, tool, layers, settings } = state;
  const fileRef = useRef<HTMLInputElement>(null);

  const [lengthMm, setLengthMm] = useState<number | ''>('');
  const isScaleTool = tool === 'scale';

  const planImages = useMemo(
    () =>
      layers.flatMap((l) =>
        l.objects.filter(
          (o): o is Extract<CanvasObject, { type: 'image' }> => o.type === 'image',
        ),
      ),
    [layers],
  );
  const hasPlan = planImages.length > 0;
  const planVisible = planImages.some((img) => img.visible !== false);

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

  const importImage = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result);
      void preloadImage(src).then((img) => {
        const maxW = settings.width * 0.7;
        const maxH = settings.height * 0.7;
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const id = uid('img');
        dispatch({
          type: 'ADD_OBJECT',
          object: {
            id,
            type: 'image',
            x: (settings.width - w) / 2,
            y: (settings.height - h) / 2,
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
      <div className="panel-title-hint">
        <h2 className="panel-title">Масштабирование плана</h2>
        <p className="panel-lead panel-lead-tooltip">
          Загрузите план, проведите линию по эталону, укажите реальный размер и
          нажмите «Применить» — масштаб сохранится, ручки масштабирования исчезнут.
        </p>
      </div>

      <div className="scale-plan-actions">
        <button
          type="button"
          className="secondary-btn scale-icon-btn"
          onClick={() => fileRef.current?.click()}
          title="Загрузить план"
          aria-label="Загрузить план"
        >
          <ImagePlus size={16} />
        </button>
        <button
          type="button"
          className="secondary-btn scale-icon-btn"
          disabled={!hasPlan}
          onClick={() =>
            dispatch({ type: 'SET_IMAGES_VISIBLE', visible: !planVisible })
          }
          title={planVisible ? 'Скрыть план' : 'Показать план'}
          aria-label={planVisible ? 'Скрыть план' : 'Показать план'}
        >
          {planVisible ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </div>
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

      <button
        type="button"
        className={`shape-kind-btn scale-tool-btn ${isScaleTool ? 'active' : ''}`}
        onClick={() => (isScaleTool ? deactivate() : activate())}
        title="Масштабирование плана"
      >
        <Ruler size={16} />
        <span>
          {isScaleTool ? 'Режим масштабирования включён' : 'Включить масштабирование плана'}
        </span>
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
