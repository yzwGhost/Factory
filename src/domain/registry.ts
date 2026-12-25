import type {
  BuildingDef,
  BuildingType,
  ItemDef,
  OreDef,
  Rarity,
  RecipeBuildingType,
  RecipeDef,
} from './types';

export const RARITY_ORDER: readonly Rarity[] = ['common', 'rare', 'uncommon', 'epic'];
export const RARITY_LABELS: Record<Rarity, string> = {
  common: '普通',
  rare: '稀有',
  uncommon: '罕见',
  epic: '史诗',
};

export const ORE_DEFINITIONS: readonly OreDef[] = [
  {
    id: 'iron_ore',
    name: '铁矿',
    kind: 'ore',
    rarity: 'common',
    iconKey: 'iron_ore',
    zonesPerResource: 2,
    totalDepositCount: 8,
    perDepositMaxRatePerMinute: 60,
  },
  {
    id: 'copper_ore',
    name: '铜矿',
    kind: 'ore',
    rarity: 'common',
    iconKey: 'copper_ore',
    zonesPerResource: 2,
    totalDepositCount: 8,
    perDepositMaxRatePerMinute: 60,
  },
  {
    id: 'stone',
    name: '石矿',
    kind: 'ore',
    rarity: 'common',
    iconKey: 'stone',
    zonesPerResource: 2,
    totalDepositCount: 8,
    perDepositMaxRatePerMinute: 60,
  },
  {
    id: 'coal',
    name: '煤矿',
    kind: 'ore',
    rarity: 'common',
    iconKey: 'coal',
    zonesPerResource: 2,
    totalDepositCount: 8,
    perDepositMaxRatePerMinute: 60,
  },
  {
    id: 'quartz',
    name: '石英矿',
    kind: 'ore',
    rarity: 'common',
    iconKey: 'quartz',
    zonesPerResource: 2,
    totalDepositCount: 8,
    perDepositMaxRatePerMinute: 60,
  },
  {
    id: 'silver_ore',
    name: '银矿',
    kind: 'ore',
    rarity: 'rare',
    iconKey: 'silver_ore',
    zonesPerResource: 2,
    totalDepositCount: 4,
    perDepositMaxRatePerMinute: 40,
  },
  {
    id: 'gold_ore',
    name: '金矿',
    kind: 'ore',
    rarity: 'rare',
    iconKey: 'gold_ore',
    zonesPerResource: 2,
    totalDepositCount: 4,
    perDepositMaxRatePerMinute: 40,
  },
  {
    id: 'titanium_ore',
    name: '钛矿',
    kind: 'ore',
    rarity: 'rare',
    iconKey: 'titanium_ore',
    zonesPerResource: 2,
    totalDepositCount: 4,
    perDepositMaxRatePerMinute: 40,
  },
  {
    id: 'obsidian',
    name: '黑曜石',
    kind: 'ore',
    rarity: 'uncommon',
    iconKey: 'obsidian',
    zonesPerResource: 2,
    totalDepositCount: 2,
    perDepositMaxRatePerMinute: 20,
  },
  {
    id: 'diamond_ore',
    name: '钻石矿',
    kind: 'ore',
    rarity: 'uncommon',
    iconKey: 'diamond_ore',
    zonesPerResource: 2,
    totalDepositCount: 2,
    perDepositMaxRatePerMinute: 20,
  },
  {
    id: 'uranium_ore',
    name: '铀矿',
    kind: 'ore',
    rarity: 'uncommon',
    iconKey: 'uranium_ore',
    zonesPerResource: 2,
    totalDepositCount: 2,
    perDepositMaxRatePerMinute: 20,
  },
  {
    id: 'rare_crystal',
    name: '稀有晶体',
    kind: 'ore',
    rarity: 'epic',
    iconKey: 'rare_crystal',
    zonesPerResource: 1,
    totalDepositCount: 1,
    perDepositMaxRatePerMinute: 10,
  },
];

export const PRODUCT_DEFINITIONS: readonly ItemDef[] = [
  { id: 'iron_plate', name: '铁板', kind: 'product', glyph: '▰', color: '#a4afb7' },
  { id: 'copper_plate', name: '铜板', kind: 'product', glyph: '▰', color: '#c48a61' },
  { id: 'stone_brick', name: '石砖', kind: 'product', glyph: '▦', color: '#b9b7ae' },
  { id: 'carbon_material', name: '碳材料', kind: 'product', glyph: '◆', color: '#7b828a' },
  { id: 'fuel_block', name: '燃料块', kind: 'product', glyph: '▣', color: '#9b8259' },
  { id: 'glass', name: '玻璃', kind: 'product', glyph: '◇', color: '#a9cbd5' },
  { id: 'silicon', name: '硅材料', kind: 'product', glyph: '⬡', color: '#aab5c0' },
  { id: 'silver_ingot', name: '银锭', kind: 'product', glyph: '▭', color: '#c9d1d8' },
  { id: 'gold_ingot', name: '金锭', kind: 'product', glyph: '▭', color: '#e0bd62' },
  { id: 'titanium_ingot', name: '钛锭', kind: 'product', glyph: '▭', color: '#8fa7ba' },
  { id: 'titanium_alloy', name: '钛合金', kind: 'product', glyph: '◈', color: '#a7bccb' },
  { id: 'heat_resistant_material', name: '耐热材料', kind: 'product', glyph: '▤', color: '#b78568' },
  { id: 'diamond', name: '钻石', kind: 'product', glyph: '◆', color: '#b5dceb' },
  { id: 'precision_part', name: '精密零件', kind: 'product', glyph: '⚙', color: '#c2a26e' },
  { id: 'nuclear_fuel', name: '核燃料', kind: 'product', glyph: '☢', color: '#a9c56b' },
  { id: 'advanced_research_material', name: '高级科研材料', kind: 'product', glyph: '✦', color: '#b594d6' },
  { id: 'gear', name: '齿轮', kind: 'product', glyph: '⚙', color: '#b8a579' },
  { id: 'copper_wire', name: '铜线', kind: 'product', glyph: '◎', color: '#c98658' },
  { id: 'circuit_board', name: '电路板', kind: 'product', glyph: '▦', color: '#7ba68a' },
];

export const ALL_ITEMS: readonly ItemDef[] = [...ORE_DEFINITIONS, ...PRODUCT_DEFINITIONS];

export const ITEMS_BY_ID: ReadonlyMap<string, ItemDef> = new Map(ALL_ITEMS.map((item) => [item.id, item]));
export const ORES_BY_ID: ReadonlyMap<string, OreDef> = new Map(ORE_DEFINITIONS.map((ore) => [ore.id, ore]));

export function getItemDef(itemId: string): ItemDef | undefined {
  return ITEMS_BY_ID.get(itemId);
}

export function getOreDef(itemId: string): OreDef | undefined {
  return ORES_BY_ID.get(itemId);
}

export function itemName(itemId: string): string {
  return ITEMS_BY_ID.get(itemId)?.name ?? itemId;
}

export function oreName(itemId: string): string {
  return ORES_BY_ID.get(itemId)?.name ?? itemId;
}

export const BUILDING_DEFINITIONS: readonly BuildingDef[] = [
  {
    id: 'mining_drill',
    name: '采矿机',
    iconKey: 'mining_drill',
    animated: true,
    inputBufferCapacity: 0,
    outputBufferCapacity: 60,
    miningRatePerMinute: 30,
  },
  {
    id: 'smelter',
    name: '冶炼炉',
    iconKey: 'smelter',
    animated: true,
    inputBufferCapacity: 60,
    outputBufferCapacity: 60,
    recipeBuildingType: 'smelter',
  },
  {
    id: 'assembler',
    name: '组装机',
    iconKey: 'assembler',
    animated: true,
    inputBufferCapacity: 60,
    outputBufferCapacity: 60,
    recipeBuildingType: 'assembler',
  },
  {
    id: 'storage',
    name: '仓库',
    iconKey: 'storage',
    animated: false,
    inputBufferCapacity: 0,
    outputBufferCapacity: 0,
    storageCapacity: 1000,
  },
];

export const BUILDINGS_BY_ID: ReadonlyMap<BuildingType, BuildingDef> = new Map(
  BUILDING_DEFINITIONS.map((def) => [def.id, def]),
);

export const BUILDING_ID_PREFIX: Record<BuildingType, string> = {
  mining_drill: 'MIN',
  smelter: 'SML',
  assembler: 'ASM',
  storage: 'STO',
};

export function getBuildingDef(type: BuildingType): BuildingDef {
  const def = BUILDINGS_BY_ID.get(type);
  if (!def) throw new Error('Unknown building definition: ' + type);
  return def;
}

export const RECIPE_DEFINITIONS: readonly RecipeDef[] = [
  {
    id: 'iron_plate',
    name: '铁板',
    buildingType: 'smelter',
    inputs: [{ itemId: 'iron_ore', qty: 1 }],
    outputs: [{ itemId: 'iron_plate', qty: 1 }],
    durationTicks: 2,
    sortOrder: 10,
  },
  {
    id: 'copper_plate',
    name: '铜板',
    buildingType: 'smelter',
    inputs: [{ itemId: 'copper_ore', qty: 1 }],
    outputs: [{ itemId: 'copper_plate', qty: 1 }],
    durationTicks: 2,
    sortOrder: 20,
  },
  {
    id: 'stone_brick',
    name: '石砖',
    buildingType: 'smelter',
    inputs: [{ itemId: 'stone', qty: 1 }],
    outputs: [{ itemId: 'stone_brick', qty: 1 }],
    durationTicks: 2,
    sortOrder: 30,
  },
  {
    id: 'carbon_material',
    name: '碳材料',
    buildingType: 'smelter',
    inputs: [{ itemId: 'coal', qty: 1 }],
    outputs: [{ itemId: 'carbon_material', qty: 1 }],
    durationTicks: 3,
    sortOrder: 40,
  },
  {
    id: 'glass',
    name: '玻璃',
    buildingType: 'smelter',
    inputs: [{ itemId: 'quartz', qty: 1 }],
    outputs: [{ itemId: 'glass', qty: 1 }],
    durationTicks: 3,
    sortOrder: 50,
  },
  {
    id: 'silicon',
    name: '硅材料',
    buildingType: 'smelter',
    inputs: [{ itemId: 'quartz', qty: 2 }],
    outputs: [{ itemId: 'silicon', qty: 1 }],
    durationTicks: 5,
    sortOrder: 60,
  },
  {
    id: 'silver_ingot',
    name: '银锭',
    buildingType: 'smelter',
    inputs: [{ itemId: 'silver_ore', qty: 1 }],
    outputs: [{ itemId: 'silver_ingot', qty: 1 }],
    durationTicks: 4,
    sortOrder: 70,
  },
  {
    id: 'gold_ingot',
    name: '金锭',
    buildingType: 'smelter',
    inputs: [{ itemId: 'gold_ore', qty: 1 }],
    outputs: [{ itemId: 'gold_ingot', qty: 1 }],
    durationTicks: 4,
    sortOrder: 80,
  },
  {
    id: 'titanium_ingot',
    name: '钛锭',
    buildingType: 'smelter',
    inputs: [{ itemId: 'titanium_ore', qty: 1 }],
    outputs: [{ itemId: 'titanium_ingot', qty: 1 }],
    durationTicks: 5,
    sortOrder: 90,
  },
  {
    id: 'fuel_block',
    name: '燃料块',
    buildingType: 'assembler',
    inputs: [{ itemId: 'coal', qty: 2 }],
    outputs: [{ itemId: 'fuel_block', qty: 1 }],
    durationTicks: 4,
    sortOrder: 110,
  },
  {
    id: 'titanium_alloy',
    name: '钛合金',
    buildingType: 'assembler',
    inputs: [
      { itemId: 'titanium_ingot', qty: 1 },
      { itemId: 'iron_plate', qty: 1 },
    ],
    outputs: [{ itemId: 'titanium_alloy', qty: 1 }],
    durationTicks: 6,
    sortOrder: 120,
  },
  {
    id: 'heat_resistant_material',
    name: '耐热材料',
    buildingType: 'assembler',
    inputs: [
      { itemId: 'obsidian', qty: 1 },
      { itemId: 'carbon_material', qty: 1 },
    ],
    outputs: [{ itemId: 'heat_resistant_material', qty: 1 }],
    durationTicks: 6,
    sortOrder: 130,
  },
  {
    id: 'diamond',
    name: '钻石',
    buildingType: 'assembler',
    inputs: [{ itemId: 'diamond_ore', qty: 1 }],
    outputs: [{ itemId: 'diamond', qty: 1 }],
    durationTicks: 6,
    sortOrder: 140,
  },
  {
    id: 'precision_part',
    name: '精密零件',
    buildingType: 'assembler',
    inputs: [
      { itemId: 'diamond', qty: 1 },
      { itemId: 'silver_ingot', qty: 1 },
    ],
    outputs: [{ itemId: 'precision_part', qty: 1 }],
    durationTicks: 8,
    sortOrder: 150,
  },
  {
    id: 'nuclear_fuel',
    name: '核燃料',
    buildingType: 'assembler',
    inputs: [{ itemId: 'uranium_ore', qty: 2 }],
    outputs: [{ itemId: 'nuclear_fuel', qty: 1 }],
    durationTicks: 8,
    sortOrder: 160,
  },
  {
    id: 'advanced_research_material',
    name: '高级科研材料',
    buildingType: 'assembler',
    inputs: [
      { itemId: 'rare_crystal', qty: 1 },
      { itemId: 'gold_ingot', qty: 1 },
    ],
    outputs: [{ itemId: 'advanced_research_material', qty: 1 }],
    durationTicks: 10,
    sortOrder: 170,
  },
  {
    id: 'gear',
    name: '齿轮',
    buildingType: 'assembler',
    inputs: [{ itemId: 'iron_plate', qty: 2 }],
    outputs: [{ itemId: 'gear', qty: 1 }],
    durationTicks: 4,
    sortOrder: 180,
  },
  {
    id: 'copper_wire',
    name: '铜线',
    buildingType: 'assembler',
    inputs: [{ itemId: 'copper_plate', qty: 1 }],
    outputs: [{ itemId: 'copper_wire', qty: 2 }],
    durationTicks: 2,
    sortOrder: 190,
  },
  {
    id: 'circuit_board',
    name: '电路板',
    buildingType: 'assembler',
    inputs: [
      { itemId: 'iron_plate', qty: 1 },
      { itemId: 'copper_wire', qty: 2 },
    ],
    outputs: [{ itemId: 'circuit_board', qty: 1 }],
    durationTicks: 6,
    sortOrder: 200,
  },
];

export const RECIPES_BY_ID: ReadonlyMap<string, RecipeDef> = new Map(
  RECIPE_DEFINITIONS.map((recipe) => [recipe.id, recipe]),
);

export function getRecipeDef(recipeId: string | undefined): RecipeDef | undefined {
  return recipeId ? RECIPES_BY_ID.get(recipeId) : undefined;
}

export function getRecipesForBuilding(buildingType: RecipeBuildingType): readonly RecipeDef[] {
  return RECIPE_DEFINITIONS.filter((recipe) => recipe.buildingType === buildingType).sort(
    (a, b) => a.sortOrder - b.sortOrder,
  );
}

export function getBuildableRecipes(buildingType: BuildingType): readonly RecipeDef[] {
  if (buildingType === 'smelter' || buildingType === 'assembler') {
    return getRecipesForBuilding(buildingType);
  }
  return [];
}

export function getRecipeOutputItemIds(recipe: RecipeDef): string[] {
  return recipe.outputs.map((output) => output.itemId);
}

export function getRecipeInputItemIds(recipe: RecipeDef): string[] {
  return recipe.inputs.map((input) => input.itemId);
}

export function getRecipeOutputRatePerMinute(recipe: RecipeDef): number {
  const totalOutput = recipe.outputs.reduce((sum, output) => sum + output.qty, 0);
  return (totalOutput * 60) / recipe.durationTicks;
}

export function getResourceDefinitionsForRarity(rarity: Rarity): readonly OreDef[] {
  return ORE_DEFINITIONS.filter((ore) => ore.rarity === rarity);
}

export function totalResourceZones(): number {
  return ORE_DEFINITIONS.reduce((sum, ore) => sum + ore.zonesPerResource, 0);
}

export function totalVirtualDeposits(): number {
  return ORE_DEFINITIONS.reduce((sum, ore) => sum + ore.totalDepositCount, 0);
}
