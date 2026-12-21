import { describe, expect, it } from 'vitest';
import { InventoryConstants } from '@/core/inventoryConstants';
import { isJewel as isRuleJewel, itemDef } from '@/controllers/item_rules';
import { itemBaseName } from '@versions/shared/items/itemsDatabase';
import { pickupSound } from '@/controllers/sound/combat';
import { isJewel, isUpgradeJewel, jewelTargetError } from './jewelUpgrade';
import type { Item } from '../../ecs/world';

const IN_BAG = InventoryConstants.EquippableSlotsCount;
const makeItem = (group: number, num: number, extra: Partial<Item> = {}): Item =>
  ({ group, num, lvl: 0, ...extra }) as Item;

describe('custom SSF Excellent jewels (14,240 Excellence & 14,241 Reforge)', () => {
  const EXCELLENCE = makeItem(14, 240);
  const REFORGE = makeItem(14, 241);

  it('registers both jewels in the item database, rules, and jewel pickup sounds', () => {
    expect(itemBaseName(14, 240)).toBe('Jewel of Excellence');
    expect(itemBaseName(14, 241)).toBe('Jewel of Reforge');

    const excDef = itemDef(14, 240);
    const refDef = itemDef(14, 241);
    expect(excDef).not.toBeNull();
    expect(refDef).not.toBeNull();
    expect(isRuleJewel(excDef!)).toBe(true);
    expect(isRuleJewel(refDef!)).toBe(true);

    expect(isJewel(EXCELLENCE)).toBe(true);
    expect(isJewel(REFORGE)).toBe(true);
    expect(isUpgradeJewel(EXCELLENCE)).toBe(true);
    expect(isUpgradeJewel(REFORGE)).toBe(true);

    expect(pickupSound(EXCELLENCE)).toBe('jewel');
    expect(pickupSound(REFORGE)).toBe('jewel');
  });

  it('enforces eligibility and 3-option cap on gear, rings, and pendants', () => {
    const normalSword = makeItem(0, 5);
    const normalRing = makeItem(13, 21);
    const excSword1 = makeItem(0, 5, { excellentFlags: 0x01 });
    const excRing2 = makeItem(13, 21, { excellentFlags: 0x03 });
    const excPendant3 = makeItem(13, 25, { excellentFlags: 0x07 });
    const excWing = makeItem(12, 5, { excellentFlags: 0x01 });
    const excAncient = makeItem(8, 1, { excellentFlags: 0x01, isAncient: true });
    const excSocket = makeItem(8, 45, { excellentFlags: 0x01, socketCount: 2 });

    // Must already be Excellent
    expect(jewelTargetError(EXCELLENCE, normalSword, IN_BAG)).not.toBeNull();
    expect(jewelTargetError(REFORGE, normalRing, IN_BAG)).not.toBeNull();

    // 1-opt & 2-opt Exc gear / rings accepted by both jewels
    expect(jewelTargetError(EXCELLENCE, excSword1, IN_BAG)).toBeNull();
    expect(jewelTargetError(EXCELLENCE, excRing2, IN_BAG)).toBeNull();
    expect(jewelTargetError(REFORGE, excRing2, IN_BAG)).toBeNull();

    // 3-opt Exc rejected by Excellence (max 3) but accepted by Reforge
    expect(jewelTargetError(EXCELLENCE, excPendant3, IN_BAG)).not.toBeNull();
    expect(jewelTargetError(REFORGE, excPendant3, IN_BAG)).toBeNull();

    // Wings, Ancient, and Socket items rejected
    expect(jewelTargetError(EXCELLENCE, excWing, IN_BAG)).not.toBeNull();
    expect(jewelTargetError(REFORGE, excAncient, IN_BAG)).not.toBeNull();
    expect(jewelTargetError(REFORGE, excSocket, IN_BAG)).not.toBeNull();
  });
});
