import { useMemo } from 'react';
import { useCanvas } from '../store/CanvasContext';
import {
  calcSoloPanels,
  calcSuspensionSystem,
  isSoloMaterialReady,
  isT24MaterialReady,
} from '../utils/suspension';
import { formatAreaM2 } from '../utils/units';

function formatLinearM(meters: number): string {
  return `${formatAreaM2(meters)} пог. м`;
}

export function SuspensionCalcPanel() {
  const { state, dispatch } = useCanvas();
  const layoutReady = isT24MaterialReady(state.layers, {
    sectionGapXMm: state.sectionGapXMm,
    sectionGapYMm: state.sectionGapYMm,
    sectionInsetXMm: state.sectionInsetXMm,
    sectionInsetYMm: state.sectionInsetYMm,
  });
  const open = state.suspensionCalcActive && layoutReady;
  const soloReady = isSoloMaterialReady(state.layers);
  const soloOpen = state.soloCalcActive && soloReady;
  const calc = useMemo(() => {
    if (!open) return null;
    return calcSuspensionSystem(state.layers, {
      sectionGapXMm: state.sectionGapXMm,
      sectionGapYMm: state.sectionGapYMm,
      sectionInsetXMm: state.sectionInsetXMm,
      sectionInsetYMm: state.sectionInsetYMm,
    });
  }, [
    open,
    state.layers,
    state.sectionGapXMm,
    state.sectionGapYMm,
    state.sectionInsetXMm,
    state.sectionInsetYMm,
  ]);
  const soloCalc = useMemo(() => {
    if (!soloOpen) return null;
    return calcSoloPanels(state.layers);
  }, [soloOpen, state.layers]);
  const hasFigures = (calc?.figureCount ?? 0) > 0;
  const sectionCount = calc?.sectionCount ?? 0;
  const sectionAreaM2 = calc?.sectionAreaM2 ?? 0;
  const panelCount = calc?.panelCount ?? 0;
  const sections = calc?.sections ?? [];
  const grid = calc?.grid ?? null;
  const soloHasFigures = (soloCalc?.figureCount ?? 0) > 0;
  const soloSectionCount = soloCalc?.sectionCount ?? 0;
  const soloPanelCount = soloCalc?.panelCount ?? 0;
  const soloFastenerCount = soloCalc?.fastenerCount ?? 0;
  const soloSections = soloCalc?.sections ?? [];

  return (
    <section className="panel suspension-calc-panel">
      <h2 className="panel-title">Расчет подвесной системы</h2>

      <button
        type="button"
        className="calc-subtitle"
        aria-expanded={open}
        disabled={!layoutReady}
        onClick={() => dispatch({ type: 'TOGGLE_SUSPENSION_CALC' })}
      >
        <span>Подсистема Т-24 SOUNDBOARD</span>
        <span className="calc-subtitle-chevron" aria-hidden="true" />
      </button>

      {open &&
        calc &&
        (!hasFigures ? (
          <p className="panel-hint">
            Нарисуйте фигуру и заполните её секциями — расчёт подвесной системы
            появится здесь
          </p>
        ) : (
          <>
            {sectionCount > 0 && (
              <div className="calc-list">
                <div className="calc-row">
                  <span>Площадь секций</span>
                  <strong>{formatAreaM2(sectionAreaM2)} м²</strong>
                </div>
              </div>
            )}

            {sections.length > 0 && (
              <ul className="calc-section-list">
                {sections.map((s) => (
                  <li key={s.label}>
                    {s.circle ? s.label : s.label.replace('×', ' × ')} — {s.count} шт
                  </li>
                ))}
              </ul>
            )}

            {grid && sectionCount > 0 && (
              <div className="calc-list calc-list-result">
                <div className="calc-row">
                  <span>Панели</span>
                  <strong>{panelCount} шт</strong>
                </div>
                <div className="calc-row">
                  <span>Главная направляющая</span>
                  <strong>{formatLinearM(grid.mainRunnerM)}</strong>
                </div>
                <div className="calc-row">
                  <span>Поперечная направляющая</span>
                  <strong>{formatLinearM(grid.crossRunnerM)}</strong>
                </div>
                <div className="calc-row">
                  <span>Пристенный уголок</span>
                  <strong>{formatLinearM(grid.wallAngleM)}</strong>
                </div>
                <div className="calc-row">
                  <span>Регулируемый подвес</span>
                  <strong>{grid.hangers} шт</strong>
                </div>
              </div>
            )}

            {calc.sectionCount === 0 && (
              <p className="calc-note">
                Заполните фигуру секциями — количество панелей попадёт в расчёт
              </p>
            )}
          </>
        ))}

      <button
        type="button"
        className="calc-subtitle calc-subtitle-next"
        aria-expanded={soloOpen}
        disabled={!soloReady}
        onClick={() => dispatch({ type: 'TOGGLE_SOLO_CALC' })}
      >
        <span>SOLO</span>
        <span className="calc-subtitle-chevron" aria-hidden="true" />
      </button>

      {soloOpen &&
        soloCalc &&
        (!soloHasFigures ? (
          <p className="panel-hint">
            Нарисуйте фигуру и заполните её секциями — расчёт подвесной системы
            появится здесь
          </p>
        ) : soloSectionCount > 0 ? (
          <>
            <ul className="calc-section-list">
              {soloSections.map((s) => (
                <li key={s.label}>
                  {s.circle ? s.label : s.label.replace('×', ' × ')} — {s.count} шт
                </li>
              ))}
            </ul>
            <div className="calc-list calc-list-result">
              <div className="calc-row">
                <span>Панели</span>
                <strong>{soloPanelCount} шт</strong>
              </div>
              <div className="calc-row">
                <span>Крепеж для монтажа</span>
                <strong>{soloFastenerCount} шт</strong>
              </div>
            </div>
          </>
        ) : (
          <p className="calc-note">
            Заполните фигуру секциями — количество панелей попадёт в расчёт
          </p>
        ))}
    </section>
  );
}
