import { useEffect } from 'react';
import { useGameStore } from '../editor/gameStore';

/**
 * Drives the fixed 1-second simulation tick from real elapsed time at 1x/2x.
 * Rendering FPS never determines production. Hiding the page actively pauses
 * simulation and resets the accumulator, so returning never bursts catch-up ticks.
 */
export function useSimulationClock(): void {
  useEffect(() => {
    let accumulator = 0;
    let last = performance.now();

    const interval = window.setInterval(() => {
      const now = performance.now();
      const elapsed = now - last;
      last = now;
      const state = useGameStore.getState();
      if (!state.gameState || state.gameState.playSpeed === 0 || document.visibilityState !== 'visible') {
        accumulator = 0;
        return;
      }
      accumulator += Math.min(Math.max(elapsed, 0), 4000);
      let processed = 0;
      while (processed < 6) {
        const current = useGameStore.getState();
        if (!current.gameState || current.gameState.playSpeed === 0) break;
        const tickMs = 1000 / current.gameState.playSpeed;
        if (accumulator < tickMs) break;
        accumulator -= tickMs;
        current.tick();
        processed += 1;
      }
      const after = useGameStore.getState();
      if (after.gameState) {
        const tickMs = 1000 / Math.max(1, after.gameState.playSpeed);
        if (accumulator > tickMs * 6) accumulator = 0;
      } else {
        accumulator = 0;
      }
    }, 100);

    const onVisibilityChange = () => {
      last = performance.now();
      accumulator = 0;
      if (document.visibilityState === 'hidden') {
        const state = useGameStore.getState();
        if (state.gameState && state.gameState.playSpeed !== 0) {
          state.setPlaySpeed(0);
          state.pushToast('页面进入后台，模拟已暂停；返回后请手动继续', 'info');
        }
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);
}
