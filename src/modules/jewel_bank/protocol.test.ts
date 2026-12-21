import { describe, expect, it } from 'vitest';
import {
  JEWEL_BANK_CATALOG,
  JewelBankStatus,
  OP_DEPOSIT_ALL,
  OP_DEPOSIT_SLOT,
  OP_DEPOSIT_SLOTS,
  OP_SYNC,
  OP_WITHDRAW,
  RESP_BALANCES,
  WithdrawMode,
  classifyJewelItem,
  decodeResponse,
  encodeDepositAll,
  encodeDepositSlot,
  encodeDepositSlots,
  encodeSync,
  encodeWithdraw,
} from './protocol';

describe('jewel_bank protocol', () => {
  it('encodes Sync, DepositSlot, DepositSlots, DepositAll, and Withdraw payloads', () => {
    expect([...encodeSync()]).toEqual([OP_SYNC]);
    expect([...encodeDepositSlot(15)]).toEqual([OP_DEPOSIT_SLOT, 15]);
    expect([...encodeDepositSlots([15, 16, 15, 20])]).toEqual([OP_DEPOSIT_SLOTS, 3, 15, 16, 20]);
    expect([...encodeDepositAll()]).toEqual([OP_DEPOSIT_ALL]);
    expect([...encodeWithdraw(0, WithdrawMode.Loose, 5)]).toEqual([OP_WITHDRAW, 0, 0, 5]);
    expect([...encodeWithdraw(7, WithdrawMode.Packed30, 1)]).toEqual([OP_WITHDRAW, 7, 3, 1]);
  });

  it('decodes balances including values beyond 32-bit unsigned range', () => {
    const buf = new Uint8Array(3 + 2 * 9);
    const view = new DataView(buf.buffer);
    buf[0] = RESP_BALANCES;
    buf[1] = JewelBankStatus.Ok;
    buf[2] = 2;

    // Entry 0: Bless = 5_000_000_123 (> 2^32)
    buf[3] = 0;
    view.setBigUint64(4, 5_000_000_123n, true);

    // Entry 1: Chaos (id 7) = 42
    buf[12] = 7;
    view.setBigUint64(13, 42n, true);

    const decoded = decodeResponse(buf);
    expect(decoded).not.toBeNull();
    expect(decoded!.status).toBe(JewelBankStatus.Ok);
    expect(decoded!.balances.length).toBe(JEWEL_BANK_CATALOG.length);
    expect(decoded!.balances[0]).toBe(5_000_000_123);
    expect(decoded!.balances[7]).toBe(42);
    expect(decoded!.balances[1]).toBe(0);
  });

  it('rejects malformed or truncated responses', () => {
    expect(decodeResponse(new Uint8Array([]))).toBeNull();
    expect(decodeResponse(new Uint8Array([0x99, 0, 0]))).toBeNull();
    expect(decodeResponse(new Uint8Array([RESP_BALANCES, 0, 2, 0, 1, 2]))).toBeNull();
  });

  it('classifies all 12 loose and packed jewels accurately', () => {
    for (const entry of JEWEL_BANK_CATALOG) {
      expect(classifyJewelItem({ group: entry.singleGroup, num: entry.singleNum, durability: 1 })).toEqual({
        jewelId: entry.id,
        units: 1,
      });
      if (entry.hasPackedBundle) {
        expect(classifyJewelItem({ group: entry.packedGroup, num: entry.packedNum, lvl: 0 })).toEqual({
          jewelId: entry.id,
          units: 10,
        });
        expect(classifyJewelItem({ group: entry.packedGroup, num: entry.packedNum, lvl: 2 })).toEqual({
          jewelId: entry.id,
          units: 30,
        });
      }
    }
    expect(classifyJewelItem({ group: 14, num: 11, lvl: 8 })).toBeNull(); // Box of Kundun is not a jewel
  });
});
