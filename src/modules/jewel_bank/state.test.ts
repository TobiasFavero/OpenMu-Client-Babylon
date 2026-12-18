import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInAction } from 'mobx';
import {
  JewelBankStatus,
  OP_DEPOSIT_ALL,
  OP_DEPOSIT_SLOT,
  OP_DEPOSIT_SLOTS,
  OP_SYNC,
  OP_WITHDRAW,
  RESP_BALANCES,
  WithdrawMode,
} from './protocol';

vi.stubGlobal('location', { hostname: 'localhost', protocol: 'http:', pathname: '/online', search: '', href: 'http://localhost:5173/online' });

let Hero: typeof import('../hero').Hero;
let JewelBank: typeof import('./state').JewelBank;
let AUTO_BATCH_DEBOUNCE_MS: number;

beforeAll(async () => {
  ({ Hero } = await import('../hero'));
  ({ JewelBank, AUTO_BATCH_DEBOUNCE_MS } = await import('./state'));
}, 20_000);

function buildBalancesResponse(bless: number, status = JewelBankStatus.Ok): Uint8Array {
  const buf = new Uint8Array(3 + 9);
  const view = new DataView(buf.buffer);
  buf[0] = RESP_BALANCES;
  buf[1] = status;
  buf[2] = 1;
  buf[3] = 0; // Jewel of Bless
  view.setBigUint64(4, BigInt(bless), true);
  return buf;
}

describe('JewelBank state', () => {
  const sent: Uint8Array[] = [];

  beforeEach(() => {
    vi.useFakeTimers();
    sent.length = 0;
    runInAction(() => {
      Hero.name = '';
      Hero.items.fill(null);
      JewelBank.balances.fill(0);
      JewelBank.autoDeposit = true;
      JewelBank.busy = false;
      JewelBank.synced = false;
    });
    JewelBank.attach(payload => sent.push(payload));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends Sync on character join, handles DepositAll, Withdraw, and updates balances', () => {
    runInAction(() => {
      Hero.name = 'TestHero';
    });
    expect(sent.map(p => [...p])).toContainEqual([OP_SYNC]);

    sent.length = 0;
    JewelBank.depositAll();
    expect(sent.map(p => [...p])).toEqual([[OP_DEPOSIT_ALL]]);

    JewelBank.onPacket(buildBalancesResponse(15));
    expect(JewelBank.balances[0]).toBe(15);
    expect(JewelBank.synced).toBe(true);
    expect(JewelBank.busy).toBe(false);

    sent.length = 0;
    JewelBank.withdraw(0, WithdrawMode.Loose, 3);
    expect(sent.map(p => [...p])).toEqual([[OP_WITHDRAW, 0, WithdrawMode.Loose, 3]]);
  });

  it('batches rapid pickups into one OP_DEPOSIT_SLOTS after 1.5s debounce and skips withdrawn jewels', () => {
    runInAction(() => {
      Hero.name = 'TestHero';
    });
    JewelBank.onPacket(buildBalancesResponse(10));
    sent.length = 0;

    // Pick up 3 jewels in rapid succession -> nothing sent yet before debounce expires
    runInAction(() => {
      Hero.items[15] = { group: 14, num: 13, lvl: 0, durability: 1 }; // Bless
    });
    vi.advanceTimersByTime(500);
    runInAction(() => {
      Hero.items[16] = { group: 14, num: 14, lvl: 0, durability: 1 }; // Soul
      Hero.items[17] = { group: 12, num: 15, lvl: 0, durability: 1 }; // Chaos
    });
    expect(sent).toEqual([]);

    // After 1.5s quiet window -> ONE single batch packet for all 3 slots
    vi.advanceTimersByTime(AUTO_BATCH_DEBOUNCE_MS);
    expect(sent.map(p => [...p])).toEqual([[OP_DEPOSIT_SLOTS, 3, 15, 16, 17]]);

    // Withdraw 1 Bless -> newly added Bless during grace window must NOT be queued
    sent.length = 0;
    JewelBank.withdraw(0, WithdrawMode.Loose, 1);
    sent.length = 0;

    runInAction(() => {
      Hero.items[18] = { group: 14, num: 13, lvl: 0, durability: 1 };
    });
    vi.advanceTimersByTime(AUTO_BATCH_DEBOUNCE_MS + 500);
    expect(sent).toEqual([]);
  });

  it('preserves existing balances when server responds with RateLimited', () => {
    JewelBank.onPacket(buildBalancesResponse(42));
    expect(JewelBank.balances[0]).toBe(42);

    JewelBank.onPacket(new Uint8Array([RESP_BALANCES, JewelBankStatus.RateLimited, 0]));
    expect(JewelBank.balances[0]).toBe(42);
    expect(JewelBank.statusKind).toBe('err');
  });

  it('deposits a single slot manually via depositSlot only for jewels', () => {
    runInAction(() => {
      Hero.name = 'TestHero';
      JewelBank.autoDeposit = false;
      Hero.items[14] = { group: 14, num: 14, lvl: 0, durability: 1 }; // Jewel of Soul
      Hero.items[15] = { group: 14, num: 11, lvl: 8, durability: 1 }; // Box of Kundun +1
    });
    sent.length = 0;

    expect(JewelBank.depositSlot(15)).toBe(false);
    expect(sent).toEqual([]);

    expect(JewelBank.depositSlot(14)).toBe(true);
    expect(sent.map(p => [...p])).toEqual([[OP_DEPOSIT_SLOT, 14]]);
  });
});
