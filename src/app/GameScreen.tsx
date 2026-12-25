import { useEffect } from 'react';
import { ReactFlowProvider } from '@xyflow/react';
import { TopBar } from '../components/TopBar';
import { StatusBar } from '../components/StatusBar';
import { Toolbar } from '../components/Toolbar';
import { Inspector, SelectionBar } from '../components/Inspector';
import { RecipePicker } from '../components/RecipePicker';
import { NodeContextMenu } from '../components/NodeContextMenu';
import { StatsPanel } from '../components/StatsPanel';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ConflictDialog } from '../components/ConflictDialog';
import { ToastStack } from '../components/ToastStack';
import { CanvasBoard } from '../editor/CanvasBoard';
import { useGameStore } from '../editor/gameStore';
import { startAutoSave, stopAutoSave } from './cloudSync';
import { useSimulationClock } from './useSimulationClock';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

export function GameScreen({ shortcutsDisabled = false }: { shortcutsDisabled?: boolean }) {
  useSimulationClock();
  useKeyboardShortcuts(shortcutsDisabled);
  const autoSaveIntervalSeconds = useGameStore((state) => state.autoSaveIntervalSeconds);

  useEffect(() => {
    startAutoSave(Math.max(1, autoSaveIntervalSeconds) * 1000);
    return () => stopAutoSave();
  }, [autoSaveIntervalSeconds]);

  return (
    <ReactFlowProvider>
      <div className="game-shell">
        <TopBar />
        <div className="workspace">
          <CanvasBoard />
          <Toolbar />
          <Inspector />
          <SelectionBar />
          <RecipePicker />
          <StatsPanel />
        </div>
        <StatusBar />
        <NodeContextMenu />
        <ConfirmDialog />
        <ConflictDialog />
        <ToastStack />
      </div>
    </ReactFlowProvider>
  );
}
