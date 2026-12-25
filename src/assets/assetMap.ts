import rawAssetMap from './asset-map.json';
import type { BuildingType } from '../domain/types';

export const ASSET_BASE_URL = '/assets/factory/';

export interface OreAssets {
  name: string;
  png: string;
  webp: string;
}

export interface BuildingAssets {
  name: string;
  approvedStatic: string;
  approvedStaticWebp: string;
  animationStill?: string;
  workingGif?: string;
  workingWebp?: string;
  workingStrip?: string;
  frameWidth?: number;
  frameHeight?: number;
  frameCount?: number;
  frameDurationMs?: number;
  loop?: boolean;
  animated: boolean;
}

export interface FactoryAssetMap {
  version: string;
  canvasSize: { width: number; height: number };
  rendering: string;
  ores: Record<string, OreAssets>;
  buildings: Record<string, BuildingAssets>;
}

export const FACTORY_ASSET_MAP = rawAssetMap as unknown as FactoryAssetMap;

export function assetUrl(relativePath: string): string {
  return ASSET_BASE_URL + relativePath.replace(/^\/+/, '');
}

export function getOreAssets(itemId: string): OreAssets | undefined {
  return FACTORY_ASSET_MAP.ores[itemId];
}

export function getOreIconUrl(itemId: string, format: 'webp' | 'png' = 'webp'): string | undefined {
  const entry = getOreAssets(itemId);
  if (!entry) return undefined;
  return assetUrl(format === 'webp' ? entry.webp : entry.png);
}

export function getBuildingAssets(buildingType: string): BuildingAssets | undefined {
  return FACTORY_ASSET_MAP.buildings[buildingType];
}

export function getBuildingToolbarIcon(buildingType: BuildingType): string | undefined {
  const assets = getBuildingAssets(buildingType);
  return assets ? assetUrl(assets.approvedStaticWebp || assets.approvedStatic) : undefined;
}

export function getBuildingCanvasStillUrl(buildingType: BuildingType): string | undefined {
  const assets = getBuildingAssets(buildingType);
  if (!assets) return undefined;
  if (assets.animated && assets.animationStill) return assetUrl(assets.animationStill);
  return assetUrl(assets.approvedStaticWebp || assets.approvedStatic);
}

export function getBuildingWorkingStripUrl(buildingType: BuildingType): string | undefined {
  const assets = getBuildingAssets(buildingType);
  if (!assets || !assets.animated || !assets.workingStrip) return undefined;
  return assetUrl(assets.workingStrip);
}

export function getBuildingAnimationMeta(buildingType: BuildingType): {
  frameCount: number;
  frameDurationMs: number;
  loop: boolean;
} | undefined {
  const assets = getBuildingAssets(buildingType);
  if (!assets || !assets.animated) return undefined;
  return {
    frameCount: assets.frameCount ?? 8,
    frameDurationMs: assets.frameDurationMs ?? 180,
    loop: assets.loop ?? true,
  };
}

export function assertAssetMapLoaded(): boolean {
  return Object.keys(FACTORY_ASSET_MAP.ores).length === 12 && Object.keys(FACTORY_ASSET_MAP.buildings).length === 4;
}
