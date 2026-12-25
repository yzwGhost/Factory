import { createSeededRng } from './rng';
import type { ResourceZoneNode, Vec2 } from './types';

/**
 * Enlarged left resource belt: 3 columns x 4 rows = 12 category regions.
 * Each ore type owns one region; its A/B zone nodes are scattered irregularly
 * inside that region instead of being laid out in a rigid single column.
 */
export const RESOURCE_BELT_LAYOUT = {
  originX: -1160,
  originY: -900,
  columns: 3,
  rows: 4,
  regionWidth: 300,
  regionHeight: 230,
  gapX: 24,
  gapY: 22,
  nodeWidth: 120,
  nodeHeight: 128,
} as const;

export interface CategoryRegionRect {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getCategoryRegionRect(regionIndex: number): CategoryRegionRect {
  if (
    !Number.isInteger(regionIndex) ||
    regionIndex < 0 ||
    regionIndex >= RESOURCE_BELT_LAYOUT.columns * RESOURCE_BELT_LAYOUT.rows
  ) {
    throw new Error('Category region index out of range: ' + regionIndex);
  }
  const column = regionIndex % RESOURCE_BELT_LAYOUT.columns;
  const row = Math.floor(regionIndex / RESOURCE_BELT_LAYOUT.columns);
  return {
    index: regionIndex,
    x: RESOURCE_BELT_LAYOUT.originX + column * (RESOURCE_BELT_LAYOUT.regionWidth + RESOURCE_BELT_LAYOUT.gapX),
    y: RESOURCE_BELT_LAYOUT.originY + row * (RESOURCE_BELT_LAYOUT.regionHeight + RESOURCE_BELT_LAYOUT.gapY),
    width: RESOURCE_BELT_LAYOUT.regionWidth,
    height: RESOURCE_BELT_LAYOUT.regionHeight,
  };
}

export function generateCategoryZonePositions(
  seed: string,
  itemId: string,
  zoneCount: number,
  regionIndex: number,
): Vec2[] {
  const rect = getCategoryRegionRect(regionIndex);
  const rng = createSeededRng(String(seed) + ':zone-pos:' + itemId);
  const nodeWidth = RESOURCE_BELT_LAYOUT.nodeWidth;
  const nodeHeight = RESOURCE_BELT_LAYOUT.nodeHeight;

  if (zoneCount === 1) {
    const x = rect.x + 58 + rng() * 70;
    const y = rect.y + 32 + rng() * 58;
    return [{ x, y }];
  }
  if (zoneCount !== 2) {
    throw new Error('V1 grouped belt supports 1 or 2 aggregate zones per ore category');
  }

  // Two independent zone nodes stay in the same category region, separated
  // horizontally with random vertical offsets and jitter; they never overlap.
  const leftFirst = rng() < 0.5;
  const leftOffset = 14 + rng() * 12;
  const gap = 16 + rng() * 8;
  const rightOffset = leftOffset + nodeWidth + gap;
  const y1 = rect.y + 14 + rng() * (rect.height - 14 - nodeHeight - 12);
  const y2 = rect.y + 14 + rng() * (rect.height - 14 - nodeHeight - 12);
  const left: Vec2 = { x: rect.x + leftOffset, y: y1 };
  const right: Vec2 = { x: rect.x + rightOffset, y: y2 };
  return leftFirst ? [left, right] : [right, left];
}

export interface CategoryRegionView {
  itemId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  firstSlotIndex: number;
}

export function getCategoryRegionViews(zones: readonly ResourceZoneNode[]): CategoryRegionView[] {
  const byItem = new Map<string, ResourceZoneNode[]>();
  for (const zone of zones) {
    const list = byItem.get(zone.itemId);
    if (list) list.push(zone);
    else byItem.set(zone.itemId, [zone]);
  }
  const views: CategoryRegionView[] = [];
  for (const [itemId, list] of byItem) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let firstSlotIndex = Infinity;
    for (const zone of list) {
      minX = Math.min(minX, zone.position.x);
      minY = Math.min(minY, zone.position.y);
      maxX = Math.max(maxX, zone.position.x + RESOURCE_BELT_LAYOUT.nodeWidth);
      maxY = Math.max(maxY, zone.position.y + RESOURCE_BELT_LAYOUT.nodeHeight);
      firstSlotIndex = Math.min(firstSlotIndex, zone.slotIndex);
    }
    const padX = 14;
    const padY = 14;
    views.push({
      itemId,
      x: minX - padX,
      y: minY - padY,
      width: maxX - minX + padX * 2,
      height: maxY - minY + padY * 2,
      firstSlotIndex,
    });
  }
  return views.sort((a, b) => a.firstSlotIndex - b.firstSlotIndex);
}

export interface BeltBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function getResourceBeltBounds(zones: readonly ResourceZoneNode[]): BeltBounds | null {
  if (zones.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const zone of zones) {
    minX = Math.min(minX, zone.position.x);
    minY = Math.min(minY, zone.position.y);
    maxX = Math.max(maxX, zone.position.x + RESOURCE_BELT_LAYOUT.nodeWidth);
    maxY = Math.max(maxY, zone.position.y + RESOURCE_BELT_LAYOUT.nodeHeight);
  }
  const padX = 44;
  const padTop = 48;
  const padBottom = 44;
  return {
    x: minX - padX,
    y: minY - padTop,
    width: maxX - minX + padX * 2,
    height: maxY - minY + padTop + padBottom,
  };
}
