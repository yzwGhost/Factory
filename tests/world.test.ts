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

describe('permanent world generation', () => {
  it('creates 23 ordered zones, 59 deposits and a deterministic layout hash', () => {
    const zones = generateResourceZones('seed-alpha');
    expect(zones).toHaveLength(23);
    expect(zones.reduce((sum, zone) => sum + zone.depositCount, 0)).toBe(59);
    expect(rarityDepositTotals(zones)).toEqual({ common: 40, rare: 12, uncommon: 6, epic: 1 });
    expect(zones.map((zone) => zone.slotIndex)).toEqual(Array.from({ length: 23 }, (_, i) => i));
    expect(new Set(zones.map((zone) => zone.id)).size).toBe(23);

    // Rarity order by slot: 10 common, 6 rare, 6 uncommon, 1 epic.
    expect(zones.slice(0, 10).every((zone) => zone.rarity === 'common')).toBe(true);
    expect(zones.slice(10, 16).every((zone) => zone.rarity === 'rare')).toBe(true);
    expect(zones.slice(16, 22).every((zone) => zone.rarity === 'uncommon')).toBe(true);
    expect(zones[22].rarity).toBe('epic');

    // Same ore A/B zones are adjacent.
    for (const ore of ORE_DEFINITIONS) {
      const oreZones = zones.filter((zone) => zone.itemId === ore.id);
      expect(oreZones).toHaveLength(ore.zonesPerResource);
      if (ore.zonesPerResource === 2) {
        expect(oreZones[0].slotIndex + 1).toBe(oreZones[1].slotIndex);
        expect(oreZones[0].zoneIndex).toBe(0);
        expect(oreZones[1].zoneIndex).toBe(1);
      }
    }
    for (const zone of zones) {
      const ore = ORE_DEFINITIONS.find((entry) => entry.id === zone.itemId);
      expect(ore).toBeDefined();
      expect(zone.maxRatePerMinute).toBe(zone.depositCount * ore!.perDepositMaxRatePerMinute);
      expect(zone.position.x).toBe(-800);
      expect(zone.position.y).toBe(-800 + zone.slotIndex * 180);
    }
  });

  it('is reproducible for the same seed and varies within tier groups across seeds', () => {
    const a = generateResourceZones('seed-alpha');
    const b = generateResourceZones('seed-alpha');
    const c = generateResourceZones('seed-beta');
    expect(a).toEqual(b);
    expect(computeLayoutHash('seed-alpha', a)).toBe(computeLayoutHash('seed-alpha', b));
    expect(JSON.stringify(a)).not.toBe(JSON.stringify(c));
    // Common group still contains the same set of ore types, just re-ordered/paired differently.
    const commonA = new Set(a.filter((z) => z.rarity === 'common').map((z) => z.itemId));
    const commonC = new Set(c.filter((z) => z.rarity === 'common').map((z) => z.itemId));
    expect(commonA).toEqual(commonC);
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
    expect(fixedA.generatorVersion).toBe('v1-aggregated');
  });

  it('detects a tampered layout hash', () => {
    const world = generateWorldDefinition({ userId: 'u1', seed: 'tamper' });
    expect(verifyLayoutHash(world)).toBe(true);
    const tampered = { ...world, resourceZoneNodes: world.resourceZoneNodes.map((zone, index) => index === 0 ? { ...zone, depositCount: zone.depositCount + 1 } : zone) };
    expect(verifyLayoutHash(tampered)).toBe(false);
    expect(RARITY_ORDER).toHaveLength(4);
  });
});
