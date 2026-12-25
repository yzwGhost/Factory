import { useEffect, useRef } from 'react';
import { useGameStore } from '../editor/gameStore';
import { getBuildingDef } from '../domain/registry';
import { isResourceZoneId, resourceZoneDisplayName } from '../domain/ports';

export function NodeContextMenu() {
  const menu = useGameStore((state) => state.contextMenu);
  const world = useGameStore((state) => state.world);
  const gameState = useGameStore((state) => state.gameState);
  const closeContextMenu = useGameStore((state) => state.closeContextMenu);
  const openInspector = useGameStore((state) => state.openInspector);
  const toggleNodeDirection = useGameStore((state) => state.toggleNodeDirection);
  const requestDeleteNode = useGameStore((state) => state.requestDeleteNode);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        closeContextMenu();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeContextMenu();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menu, closeContextMenu]);

  if (!menu || !world || !gameState) return null;
  const isZone = isResourceZoneId(world, menu.nodeId);
  const building = gameState.buildingNodes[menu.nodeId];
  if (!isZone && !building) return null;

  const zone = isZone ? world.resourceZoneNodes.find((entry) => entry.id === menu.nodeId) : undefined;
  const title = zone
    ? resourceZoneDisplayName(zone)
    : building
      ? getBuildingDef(building.definitionId).name + ' ' + building.id
      : menu.nodeId;
  const menuHeight = isZone ? 132 : 152;
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - 190));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - menuHeight));

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label="节点操作菜单"
      style={{ left, top }}
      data-menu-node={menu.nodeId}
    >
      <div className="context-menu__title" title={title}>
        {title}
      </div>
      <button
        type="button"
        role="menuitem"
        className="context-menu__item"
        data-action="inspect"
        onClick={() => openInspector(menu.nodeId)}
      >
        <span className="context-menu__icon" aria-hidden="true">
          ≡
        </span>
        属性
      </button>
      <button
        type="button"
        role="menuitem"
        className="context-menu__item"
        data-action="reverse"
        title="仅交换该节点左右端口位置，不改变物流方向"
        onClick={() => toggleNodeDirection(menu.nodeId)}
      >
        <span className="context-menu__icon" aria-hidden="true">
          ⇄
        </span>
        反转方向
      </button>
      {building ? (
        <button
          type="button"
          role="menuitem"
          className="context-menu__item context-menu__item--danger"
          data-action="delete"
          onClick={() => {
            closeContextMenu();
            requestDeleteNode(menu.nodeId);
          }}
        >
          <span className="context-menu__icon" aria-hidden="true">
            ×
          </span>
          删除
        </button>
      ) : (
        <div className="context-menu__hint">固定矿区不可删除</div>
      )}
    </div>
  );
}
