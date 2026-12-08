import { useCanvas } from '../store/CanvasContext';
import { pxToMm, roundMm } from '../utils/units';

export function StatusBar() {
  const { state } = useCanvas();
  const objects = state.layers.reduce((n, l) => n + l.objects.length, 0);

  return (
    <footer className="statusbar">
      <span>
        Холст: {roundMm(pxToMm(state.settings.width))} ×{' '}
        {roundMm(pxToMm(state.settings.height))} мм
      </span>
      <span>
        Экран: {state.settings.width}×{state.settings.height} px
      </span>
      <span>Объектов: {objects}</span>
      <span>Выделено: {state.selectedIds.length}</span>
    </footer>
  );
}
