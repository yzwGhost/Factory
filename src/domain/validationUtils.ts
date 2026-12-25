import type { BuildingType, PlaySpeed } from './types';

export const ALL_BUILDING_TYPES: readonly BuildingType[] = [
  'mining_drill',
  'smelter',
  'assembler',
  'storage',
];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isSafeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value);
}

export function isBuildingType(value: unknown): value is BuildingType {
  return (
    value === 'mining_drill' ||
    value === 'smelter' ||
    value === 'assembler' ||
    value === 'storage'
  );
}

export function isPlaySpeed(value: unknown): value is PlaySpeed {
  return value === 0 || value === 1 || value === 2;
}
