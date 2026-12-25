import { describe, expect, it } from 'vitest';
import {
  computeLayoutHash,
  createSeededRng,
  generateResourceZones,
  generateWorldDefinition,
  rarityDepositTotals,
  verifyLayoutHash,
} from '../src/domain/world';
import { ORE_DEFINITIONS, RARITY_ORDER } from '../src/domain/registry';
import { RESOURCE_BELT_LAYOUT } from '../src/domain/beltLayout';

const layout = RESOURCE_BELT_LAYOUT;
const pitchX = layout.regionWidth + layout.gapX;
const pitchY = layout.regionHeight + layout.gapY;

function cellOf(position: { x: number; y: number }) {
  const col = Math.floor((position.x - layout.originX) / pitchX);
  const row = Math.floor((position.y - layout.originY) / pitchY);
  return { col, row };
}

describe('permanent grouped world generation', () => {
  it('creates 23 zones, 59 deposits and deterministic rarity slot ordering', () => {
    const zones = generateResourceZones('seed-alpha');
    expect(zones).toHaveLength(23);
    expect(zones.reduce((sum, zone) => sum + zone.depositCount, 0)).toBe(59);
    expect(rarityDepositTotals(zones)).toEqual({ common: 40, rare: 12, uncommon: 6, epic: 1 });
    expect(zones.map((zone) => zone.slotIndex)).toEqual(Array.from({ length: 23 }, (_, i) => i));
    expect(new Set(zones.map((zone) => zone.id)).size).toBe(23);

    expect(zones.slice(0, 10).every((zone) => zone.rarity === 'common')).toBe(true);
    expect(zones.slice(10, 16).every((zone) => zone.rarity === 'rare')).toBe(true);
    expect(zones.slice(16, 22).every((zone) => zone.rarity === 'uncommon')).toBe(true);
    expect(zones[22].rarity).toBe('epic');

    for (const ore of ORE_DEFINITIONS) {
      const oreZones = zones.filter((zone) => zone.itemId === ore.id);
      expect(oreZones).toHaveLength(ore.zonesPerResource);
      if (ore.zonesPerResource === 1) {
        expect(oreZones[0].zoneIndex).toBe(0);
      }
      for (const zone of oreZones) {
        expect(zone.maxRatePerMinute).toBe(zone.depositCount * ore.perDepositMaxRatePerMinute);
      }
    }
  });

  it('places each ore category in one enlarged belt region with irregular non-overlapping positions', () => {
    const zones = generateResourceZones('grouped-layout-seed');
    const cells = new Map<string, { col: number; row: number }>();

    for (const ore of ORE_DEFINITIONS) {
      const oreZones = zones.filter((zone) => zone.itemId === ore.id);
      const cell = cellOf(oreZones[0].position);
      expect(cells.has(cell.col + ':' + cell.row), ore.id + ' shares a region').toBe(false);
      cells.set(cell.col + ':' + cell.row, cell);

      const regionX = layout.originX + cell.col * pitchX;
      const regionY = layout.originY + cell.row * pitchY;
      for (const zone of oreZones) {
        // Every node stays completely inside its category region.
        expect(zone.position.x).toBeGreaterThanOrEqual(regionX);
        expect(zone.position.y).toBeGreaterThanOrEqual(regionY);
        expect(zone.position.x + layout.nodeWidth).toBeLessThanOrEqual(regionX + layout.regionWidth);
        expect(zone.position.y + layout.nodeHeight).toBeLessThanOrEqual(regionY + layout.regionHeight);
        expect(cellOf(zone.position).col).toBe(cell.col);
        expect(cellOf(zone.position).row).toBe(cell.row);
      }
      if (oreZones.length === 2) {
        // Independent A/B points are side by side in the same region with a gap.
        expect(Math.abs(oreZones[0].position.x - oreZones[1].position.x)).toBeGreaterThanOrEqual(layout.nodeWidth + 8);
      }
    }
    expect(cells.size).toBe(12);

    // No two zone nodes overlap each other anywhere on the belt.
    for (let i = 0; i < zones.length; i++) {
      for (let j = i + 1; j < zones.length; j++) {
        const a = zones[i].position;
        const b = zones[j].position;
        const overlapX = a.x < b.x + layout.nodeWidth - 0.01 && a.x + layout.nodeWidth > b.x + 0.01;
        const overlapY = a.y < b.y + layout.nodeHeight - 0.01 && a.y + layout.nodeHeight > b.y + 0.01;
        expect(overlapX && overlapY, zones[i].id + ' overlaps ' + zones[j].id).toBe(false);
      }
    }
  });

  it('is reproducible for the same seed and varies within rarity groups across seeds', () => {
    const a = generateResourceZones('seed-alpha');
    const b = generateResourceZones('seed-alpha');
    const c = generateResourceZones('seed-beta');
    expect(a).toEqual(b);
    expect(computeLayoutHash('seed-alpha', a)).toBe(computeLayoutHash('seed-alpha', b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    const commonA = new Set(a.filter((z) => z.rarity === 'common').map((z) => z.itemId));
    const commonC = new Set(c.filter((z) => z.rarity === 'common').map((z) => z.itemId));
    expect(commonA).toEqual(commonC);
  });

  it('keeps same-category grouping stable for another seed too', () => {
    for (const seed of ['seed-alpha', 'seed-beta', 'seed-gamma']) {
      const zones = generateResourceZones(seed);
      for (const ore of ORE_DEFINITIONS) {
        const oreZones = zones.filter((zone) => zone.itemId === ore.id);
        const cell = cellOf(oreZones[0].position);
        for (const zone of oreZones) expect(cellOf(zone.position)).toEqual(cell);
      }
    }
  });

  it('respects the seeded PRNG sequence', () => {
    const rng1 = createSeededRng('abc');
    const rng2 = createSeededRng('abc');
    const seq1 = Array.from({ length: 5 }, () => rng1());
    const seq2 = Array.from({ length: 5 }, () => rng2());
    expect(seq1).toEqual(seq2);
    expect(seq1.every((value) => value >= 0 && value < 1)).toBe(true);
  });

  it('generates unique world identifiers while keeping the layout hash tied to the seed', () => {
    const world1 = generateWorldDefinition({ userId: 'u1' });
    const world2 = generateWorldDefinition({ userId: 'u1' });
    expect(world1.worldId).not.toBe(world2.worldId);
    expect(world1.seed).not.toBe(world2.seed);
    expect(verifyLayoutHash(world1)).toBe(true);
    const fixedA = generateWorldDefinition({ userId: 'u1', seed: 'fixed', worldId: 'w1', createdAt: '2026-01-01T00:00:00.000Z' });
    const fixedB = generateWorldDefinition({ userId: 'u2', seed: 'fixed', worldId: 'w2', createdAt: '2026-01-02T00:00:00.000Z' });
    expect(fixedA.layoutHash).toBe(fixedB.layoutHash);
    expect(fixedA.resourceZoneNodes).toEqual(fixedB.resourceZoneNodes);
    expect(fixedA.generatorVersion).toBe('v2-grouped-belt');
  });

  it('detects a tampered layout hash', () => {
    const world = generateWorldDefinition({ userId: 'u1', seed: 'tamper' });
    expect(verifyLayoutHash(world)).toBe(true);
    const tampered = { ...world, resourceZoneNodes: world.resourceZoneNodes.map((zone, index) => index === 0 ? { ...zone, depositCount: zone.depositCount + 1 } : zone) };
    expect(verifyLayoutHash(tampered)).toBe(false);
    expect(RARITY_ORDER).toHaveLength(4);
  });
});
