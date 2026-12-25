import { createHash, randomBytes, randomUUID } from 'node:crypto';
import {
  GENERATOR_VERSION,
  type OreDef,
  type Rarity,
  type ResourceZoneNode,
  type WorldDefinition,
} from './types';
import { ORE_DEFINITIONS, RARITY_LABELS, RARITY_ORDER } from './registry';
import { createSeededRng } from './rng';
import {
  RESOURCE_BELT_LAYOUT,
  generateCategoryZonePositions,
} from './beltLayout';

export { createSeededRng } from './rng';

function shuffled<T>(items: readonly T[], rng: () => number): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function depositsForZone(ore: OreDef, zoneIndex: number): number {
  const base = Math.floor(ore.totalDepositCount / ore.zonesPerResource);
  const remainder = ore.totalDepositCount % ore.zonesPerResource;
  if (ore.zonesPerResource < 1) throw new Error('zonesPerResource must be >= 1');
  if (base < 1) throw new Error('Each resource must have at least one virtual deposit per zone');
  return base + (zoneIndex < remainder ? 1 : 0);
}

/**
 * Assigns all 12 ore types into rarity groups (common 10, rare 6, uncommon 6, epic 1).
 * Each ore category owns one region of the enlarged 3x4 resource belt; its A/B
 * aggregate zone nodes sit at irregular positions inside that category region.
 */
export function generateResourceZones(seed: string): ResourceZoneNode[] {
  const zones: ResourceZoneNode[] = [];
  let slotIndex = 0;
  let regionIndex = 0;
  const maxRegions = RESOURCE_BELT_LAYOUT.columns * RESOURCE_BELT_LAYOUT.rows;

  for (const rarity of RARITY_ORDER) {
    const ores = ORE_DEFINITIONS.filter((ore) => ore.rarity === rarity);
    // Independent sub-stream per rarity group keeps tier ordering stable.
    const rng = createSeededRng(String(seed) + ':slot-order:' + rarity);
    const orderedOres = rarity === 'epic' ? [...ores] : shuffled(ores, rng);

    for (const ore of orderedOres) {
      if (regionIndex >= maxRegions) {
        throw new Error('Resource categories exceed grouped belt capacity');
      }
      const positions = generateCategoryZonePositions(
        seed,
        ore.id,
        ore.zonesPerResource,
        regionIndex,
      );
      for (let zoneIndex = 0; zoneIndex < ore.zonesPerResource; zoneIndex++) {
        const depositCount = depositsForZone(ore, zoneIndex);
        zones.push({
          id: ore.id + ':' + zoneIndex,
          itemId: ore.id,
          zoneIndex,
          rarity,
          slotIndex,
          position: { ...positions[zoneIndex] },
          depositCount,
          perDepositMaxRatePerMinute: ore.perDepositMaxRatePerMinute,
          maxRatePerMinute: depositCount * ore.perDepositMaxRatePerMinute,
        });
        slotIndex++;
      }
      regionIndex++;
    }
  }

  return zones;
}

export function rarityDepositTotals(zones: readonly ResourceZoneNode[]): Record<Rarity, number> {
  return {
    common: zones.filter((z) => z.rarity === 'common').reduce((sum, z) => sum + z.depositCount, 0),
    rare: zones.filter((z) => z.rarity === 'rare').reduce((sum, z) => sum + z.depositCount, 0),
    uncommon: zones
      .filter((z) => z.rarity === 'uncommon')
      .reduce((sum, z) => sum + z.depositCount, 0),
    epic: zones.filter((z) => z.rarity === 'epic').reduce((sum, z) => sum + z.depositCount, 0),
  };
}

export function computeLayoutHash(seed: string, zones: readonly ResourceZoneNode[]): string {
  const canonical = {
    generatorVersion: GENERATOR_VERSION,
    seed: String(seed),
    zones: [...zones]
      .sort((a, b) => a.slotIndex - b.slotIndex)
      .map((zone) => ({
        id: zone.id,
        itemId: zone.itemId,
        zoneIndex: zone.zoneIndex,
        rarity: zone.rarity,
        slotIndex: zone.slotIndex,
        position: { x: zone.position.x, y: zone.position.y },
        depositCount: zone.depositCount,
        perDepositMaxRatePerMinute: zone.perDepositMaxRatePerMinute,
        maxRatePerMinute: zone.maxRatePerMinute,
      })),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export function verifyLayoutHash(world: Pick<WorldDefinition, 'seed' | 'resourceZoneNodes' | 'layoutHash'>): boolean {
  return computeLayoutHash(world.seed, world.resourceZoneNodes) === world.layoutHash;
}

export function generateSeed(): string {
  return randomBytes(16).toString('hex');
}

export interface GenerateWorldOptions {
  userId: string;
  seed?: string;
  worldId?: string;
  createdAt?: string;
}

/** Creates the permanent aggregate-zone world definition. Generated only by the server. */
export function generateWorldDefinition(options: GenerateWorldOptions): WorldDefinition {
  const seed = options.seed ?? generateSeed();
  const resourceZoneNodes = generateResourceZones(seed);
  const layoutHash = computeLayoutHash(seed, resourceZoneNodes);
  return {
    worldId: options.worldId ?? randomUUID(),
    userId: options.userId,
    generatorVersion: GENERATOR_VERSION,
    seed,
    resourceZoneNodes,
    layoutHash,
    createdAt: options.createdAt ?? new Date().toISOString(),
  };
}

export function describeRarity(rarity: Rarity): string {
  return RARITY_LABELS[rarity];
}
