import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_ITEMS,
  BUILDING_DEFINITIONS,
  ITEMS_BY_ID,
  ORE_DEFINITIONS,
  RECIPE_DEFINITIONS,
  getRecipesForBuilding,
  totalResourceZones,
  totalVirtualDeposits,
} from '../src/domain/registry';
import { FACTORY_ASSET_MAP } from '../src/assets/assetMap';

describe('V1.0 registry', () => {
  it('defines 12 ores, 19 products and 19 recipes with the documented split', () => {
    expect(ORE_DEFINITIONS).toHaveLength(12);
    expect(ALL_ITEMS).toHaveLength(31);
    expect(RECIPE_DEFINITIONS).toHaveLength(19);
    expect(getRecipesForBuilding('smelter')).toHaveLength(9);
    expect(getRecipesForBuilding('assembler')).toHaveLength(10);
    expect(new Set(ALL_ITEMS.map((item) => item.id)).size).toBe(31);
    expect(new Set(RECIPE_DEFINITIONS.map((recipe) => recipe.id)).size).toBe(19);
  });

  it('matches the resource quotas: 23 zones and 59 virtual deposits', () => {
    expect(totalResourceZones()).toBe(23);
    expect(totalVirtualDeposits()).toBe(59);
    const expected: Record<string, number> = {
      iron_ore: 480,
      copper_ore: 480,
      stone: 480,
      coal: 480,
      quartz: 480,
      silver_ore: 160,
      gold_ore: 160,
      titanium_ore: 160,
      obsidian: 40,
      diamond_ore: 40,
      uranium_ore: 40,
      rare_crystal: 10,
    };
    for (const ore of ORE_DEFINITIONS) {
      expect(ore.totalDepositCount * ore.perDepositMaxRatePerMinute).toBe(expected[ore.id]);
      expect(ore.totalDepositCount).toBe(ore.zonesPerResource * Math.floor(ore.totalDepositCount / ore.zonesPerResource));
    }
    expect(ORE_DEFINITIONS.find((ore) => ore.rarity === 'epic')?.zonesPerResource).toBe(1);
    for (const ore of ORE_DEFINITIONS) {
      if (ore.rarity !== 'epic') expect(ore.zonesPerResource).toBe(2);
    }
  });

  it('has valid ports, resources and duration values for every recipe', () => {
    for (const recipe of RECIPE_DEFINITIONS) {
      expect(recipe.durationTicks).toBeGreaterThanOrEqual(2);
      expect(recipe.inputs.length).toBeGreaterThan(0);
      expect(recipe.outputs.length).toBeGreaterThan(0);
      for (const entry of [...recipe.inputs, ...recipe.outputs]) {
        expect(ITEMS_BY_ID.has(entry.itemId), recipe.id + ' -> ' + entry.itemId).toBe(true);
        expect(Number.isInteger(entry.qty)).toBe(true);
        expect(entry.qty).toBeGreaterThan(0);
      }
      const recipeOutputIds = new Set(recipe.outputs.map((output) => output.itemId));
      for (const itemId of recipeOutputIds) {
        expect(ITEMS_BY_ID.get(itemId)?.kind, recipe.id + ' output kind').toBe('product');
      }
    }
    // Specific documented quantities/periods.
    expect(RECIPE_DEFINITIONS.find((r) => r.id === 'copper_wire')?.outputs).toEqual([
      { itemId: 'copper_wire', qty: 2 },
    ]);
    expect(RECIPE_DEFINITIONS.find((r) => r.id === 'copper_wire')?.durationTicks).toBe(2);
    expect(RECIPE_DEFINITIONS.find((r) => r.id === 'circuit_board')?.inputs).toEqual([
      { itemId: 'iron_plate', qty: 1 },
      { itemId: 'copper_wire', qty: 2 },
    ]);
    expect(RECIPE_DEFINITIONS.find((r) => r.id === 'advanced_research_material')?.durationTicks).toBe(10);
    expect(RECIPE_DEFINITIONS.find((r) => r.id === 'nuclear_fuel')?.inputs).toEqual([
      { itemId: 'uranium_ore', qty: 2 },
    ]);
  });

  it('has 4 building definitions with storage static-only and three animated types', () => {
    expect(BUILDING_DEFINITIONS.map((b) => b.id)).toEqual([
      'mining_drill',
      'smelter',
      'assembler',
      'storage',
    ]);
    expect(BUILDING_DEFINITIONS.find((b) => b.id === 'storage')?.animated).toBe(false);
    expect(BUILDING_DEFINITIONS.find((b) => b.id === 'mining_drill')?.animated).toBe(true);
    expect(BUILDING_DEFINITIONS.find((b) => b.id === 'smelter')?.animated).toBe(true);
    expect(BUILDING_DEFINITIONS.find((b) => b.id === 'assembler')?.animated).toBe(true);
    expect(BUILDING_DEFINITIONS.find((b) => b.id === 'storage')?.storageCapacity).toBe(1000);
  });

  it('ships every mapped asset file and all ore/building mappings', () => {
    expect(Object.keys(FACTORY_ASSET_MAP.ores)).toHaveLength(12);
    expect(Object.keys(FACTORY_ASSET_MAP.buildings)).toHaveLength(4);
    for (const ore of ORE_DEFINITIONS) {
      const assets = FACTORY_ASSET_MAP.ores[ore.iconKey];
      expect(assets, 'ore asset ' + ore.id).toBeDefined();
      for (const rel of [assets.png, assets.webp]) {
        expect(existsSync(join('public/assets/factory', rel)), rel).toBe(true);
      }
    }
    for (const [buildingId, building] of Object.entries(FACTORY_ASSET_MAP.buildings)) {
      expect(existsSync(join('public/assets/factory', building.approvedStatic)), buildingId).toBe(true);
      expect(existsSync(join('public/assets/factory', building.approvedStaticWebp)), buildingId).toBe(true);
      if (building.animated) {
        expect(existsSync(join('public/assets/factory', building.animationStill ?? '')), buildingId).toBe(true);
        expect(existsSync(join('public/assets/factory', building.workingStrip ?? '')), buildingId).toBe(true);
        expect(building.frameCount).toBe(8);
        expect(building.frameDurationMs).toBe(180);
      } else {
        expect(building.animated).toBe(false);
        expect(building.workingStrip).toBeUndefined();
      }
    }
  });
});
