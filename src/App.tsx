import { CanvasProvider } from './store/CanvasContext';
import { TopBar } from './components/TopBar';
import { CanvasStage } from './components/CanvasStage';
import { AddShapePanel } from './components/AddShapePanel';
import { SuspensionCalcPanel } from './components/SuspensionCalcPanel';
import { ScaleByLinePanel } from './components/ScaleByLinePanel';
import { StatusBar } from './components/StatusBar';

export default function App() {
  return (
    <CanvasProvider>
      <div className="app-shell app-shell-no-toolbar">
        <div className="app-main">
          <TopBar />
          <div className="workspace">
            <CanvasStage />
            <aside className="right-rail">
              <AddShapePanel />
              <SuspensionCalcPanel />
              <ScaleByLinePanel />
            </aside>
          </div>
          <StatusBar />
        </div>
      </div>
    </CanvasProvider>
  );
}
