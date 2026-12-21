import type { Item } from '@/ecs/world';

export const JEWEL_BANK_MODULE_ID = 'jewel_bank';
export const JEWEL_BANK_WINDOW_ID = `${JEWEL_BANK_MODULE_ID}:main`;

export const OP_SYNC = 0x01;
export const OP_DEPOSIT_SLOT = 0x02;
export const OP_DEPOSIT_ALL = 0x03;
export const OP_WITHDRAW = 0x04;
export const OP_DEPOSIT_SLOTS = 0x05;

export const RESP_BALANCES = 0x01;

export const enum JewelBankStatus {
  Ok = 0,
  InvalidState = 1,
  InvalidItem = 2,
  InsufficientBalance = 3,
  NoInventorySpace = 4,
  Failed = 5,
  RateLimited = 6,
}

export const enum WithdrawMode {
  Loose = 0,
  Packed10 = 1,
  Packed20 = 2,
  Packed30 = 3,
}

export type JewelCatalogEntry = {
  readonly id: number;
  readonly name: string;
  readonly shortName: string;
  readonly singleGroup: number;
  readonly singleNum: number;
  readonly packedGroup: number;
  readonly packedNum: number;
  readonly hasPackedBundle: boolean;
  readonly iconItem: Item;
};

/**
 * Season 6 jewel catalog in eGEMTYPE order (matches server Custom.OpenMU.JewelBank/JewelCatalog.cs
 * and client src/modules/chaos_mix/jewelMix.ts), plus custom SSF Excellent jewels (10, 11).
 */
const RAW_CATALOG: readonly {
  readonly name: string;
  readonly shortName: string;
  readonly single: readonly [number, number];
  readonly packed: number;
}[] = [
  { name: 'Jewel of Bless', shortName: 'Bless', single: [14, 13], packed: 30 },
  { name: 'Jewel of Soul', shortName: 'Soul', single: [14, 14], packed: 31 },
  { name: 'Jewel of Life', shortName: 'Life', single: [14, 16], packed: 136 },
  { name: 'Jewel of Creation', shortName: 'Creation', single: [14, 22], packed: 137 },
  { name: 'Jewel of Guardian', shortName: 'Guardian', single: [14, 31], packed: 138 },
  { name: 'Gemstone', shortName: 'Gemstone', single: [14, 41], packed: 139 },
  { name: 'Jewel of Harmony', shortName: 'Harmony', single: [14, 42], packed: 140 },
  { name: 'Jewel of Chaos', shortName: 'Chaos', single: [12, 15], packed: 141 },
  { name: 'Lower Refining Stone', shortName: 'Low Ref', single: [14, 43], packed: 142 },
  { name: 'Higher Refining Stone', shortName: 'High Ref', single: [14, 44], packed: 143 },
  { name: 'Jewel of Excellence', shortName: 'Excellence', single: [14, 240], packed: -1 },
  { name: 'Jewel of Reforge', shortName: 'Reforge', single: [14, 241], packed: -1 },
];

export const JEWEL_BANK_CATALOG: readonly JewelCatalogEntry[] = RAW_CATALOG.map((entry, id) => ({
  id,
  name: entry.name,
  shortName: entry.shortName,
  singleGroup: entry.single[0],
  singleNum: entry.single[1],
  packedGroup: entry.packed >= 0 ? 12 : 0,
  packedNum: entry.packed,
  hasPackedBundle: entry.packed >= 0,
  iconItem: { group: entry.single[0], num: entry.single[1], lvl: 0 },
}));

export function classifyJewelItem(
  item: Pick<Item, 'group' | 'num' | 'lvl' | 'durability'> | null | undefined
): { jewelId: number; units: number } | null {
  if (!item) return null;
  for (const entry of JEWEL_BANK_CATALOG) {
    if (item.group === entry.singleGroup && item.num === entry.singleNum) {
      return { jewelId: entry.id, units: Math.max(1, Math.round(item.durability ?? 1)) };
    }
    if (entry.hasPackedBundle && item.group === entry.packedGroup && item.num === entry.packedNum) {
      const lvl = item.lvl ?? 0;
      if (lvl >= 0 && lvl <= 2) {
        return { jewelId: entry.id, units: (lvl + 1) * 10 };
      }
      return null;
    }
  }
  return null;
}

export function encodeSync(): Uint8Array {
  return new Uint8Array([OP_SYNC]);
}

export function encodeDepositSlot(slot: number): Uint8Array {
  return new Uint8Array([OP_DEPOSIT_SLOT, slot & 0xff]);
}

export function encodeDepositAll(): Uint8Array {
  return new Uint8Array([OP_DEPOSIT_ALL]);
}

export function encodeDepositSlots(slots: readonly number[]): Uint8Array {
  const unique: number[] = [];
  for (const s of slots) {
    const b = s & 0xff;
    if (!unique.includes(b) && unique.length < 64) unique.push(b);
  }
  const out = new Uint8Array(2 + unique.length);
  out[0] = OP_DEPOSIT_SLOTS;
  out[1] = unique.length;
  for (let i = 0; i < unique.length; i++) out[2 + i] = unique[i];
  return out;
}

export function encodeWithdraw(jewelId: number, mode: WithdrawMode, count: number): Uint8Array {
  return new Uint8Array([OP_WITHDRAW, jewelId & 0xff, mode & 0xff, count & 0xff]);
}

export type JewelBankResponse = {
  status: JewelBankStatus;
  balances: number[];
};

export function decodeResponse(payload: Uint8Array): JewelBankResponse | null {
  if (payload.length < 3 || payload[0] !== RESP_BALANCES) return null;
  const status = payload[1] as JewelBankStatus;
  const count = payload[2];
  if (payload.length < 3 + count * 9) return null;

  const balances = new Array<number>(JEWEL_BANK_CATALOG.length).fill(0);
  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);

  for (let i = 0; i < count; i++) {
    const off = 3 + i * 9;
    const id = payload[off];
    const lo = view.getUint32(off + 1, true);
    const hi = view.getUint32(off + 5, true);
    const value = hi * 0x100000000 + lo;
    if (id < balances.length) {
      balances[id] = Number.isSafeInteger(value) ? value : Number.MAX_SAFE_INTEGER;
    }
  }

  return { status, balances };
}
