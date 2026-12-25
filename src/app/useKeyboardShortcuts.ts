import { useEffect } from 'react';
import { useGameStore } from '../editor/gameStore';
import type { BuildingType } from '../domain/types';

const SHORTCUT_BUILDING: Record<string, BuildingType> = {
  '1': 'mining_drill',
  '2': 'smelter',
  '3': 'assembler',
  '4': 'storage',
};

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Shortcut system kept intentionally small: 1-4 build, Esc exits the current
 * mode/picker, Delete requests a confirmed removal. Modal dialogs take priority.
 */
export function useKeyboardShortcuts(disabled: boolean): void {
  useEffect(() => {
    if (disabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const state = useGameStore.getState();
      if (state.pendingCloudConflict) return;

      if (event.key === 'Escape') {
        if (state.pendingConfirm) {
          event.preventDefault();
          state.cancelPending();
        } else if (state.contextMenu) {
          event.preventDefault();
          state.closeContextMenu();
        } else if (state.picker) {
          event.preventDefault();
          state.closePicker();
        } else if (state.buildTool) {
          event.preventDefault();
          state.setBuildTool(null);
        } else if (state.statsOpen) {
          event.preventDefault();
          state.setStatsOpen(false);
        } else if (state.accountMenuOpen) {
          event.preventDefault();
          state.closeAccountMenu();
        } else if (state.inspectorNodeId) {
          event.preventDefault();
          state.closeInspector();
        } else if (state.selectedNodeIds.length > 0 || state.selectedEdgeIds.length > 0) {
          event.preventDefault();
          state.clearSelection();
        }
        return;
      }

      if (isTypingTarget(event.target)) return;
      if (state.pendingConfirm || state.picker || state.accountMenuOpen || state.contextMenu) return;

      const building = SHORTCUT_BUILDING[event.key];
      if (building) {
        event.preventDefault();
        state.setBuildTool(building);
        return;
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (state.selectedNodeIds.length > 0 || state.selectedEdgeIds.length > 0) {
          event.preventDefault();
          state.requestDeleteSelection();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [disabled]);
}
