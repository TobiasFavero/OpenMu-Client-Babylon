import { makeObservable, observable, reaction, runInAction } from 'mobx';
import { InventoryConstants } from '@/core/inventoryConstants';
import type { Item } from '@/ecs/world';
import { Hero } from '../hero';
import {
  JEWEL_BANK_CATALOG,
  JewelBankStatus,
  WithdrawMode,
  classifyJewelItem,
  decodeResponse,
  encodeDepositAll,
  encodeDepositSlot,
  encodeDepositSlots,
  encodeSync,
  encodeWithdraw,
} from './protocol';

const AUTO_STORAGE_KEY = 'mu_jewel_bank_auto';
const WITHDRAW_SUPPRESS_MS = 2500;
/** Debounce window for batching newly picked-up jewels into one OP_DEPOSIT_SLOTS packet. */
export const AUTO_BATCH_DEBOUNCE_MS = 1500;

function readStoredAuto(): boolean {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(AUTO_STORAGE_KEY) : null;
    if (raw === '0' || raw === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function writeStoredAuto(value: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_STORAGE_KEY, value ? '1' : '0');
    }
  } catch {
    // ignore storage quota / private mode
  }
}

function itemFingerprint(item: Item): string {
  return `${item.group}:${item.num}:${item.lvl ?? 0}:${item.durability ?? 1}`;
}

function statusText(status: JewelBankStatus): string | null {
  switch (status) {
    case JewelBankStatus.Ok:
      return null;
    case JewelBankStatus.InvalidState:
      return 'Close trade/shop before using Jewel Bank.';
    case JewelBankStatus.InvalidItem:
      return 'Item cannot be deposited.';
    case JewelBankStatus.InsufficientBalance:
      return 'Not enough jewels in bank.';
    case JewelBankStatus.NoInventorySpace:
      return 'Not enough free inventory slots.';
    case JewelBankStatus.Failed:
      return 'Bank operation failed.';
    case JewelBankStatus.RateLimited:
      return 'Too fast — please wait a moment.';
  }
}

class JewelBankState {
  balances: number[] = new Array<number>(JEWEL_BANK_CATALOG.length).fill(0);
  selectedId = 0;
  synced = false;
  busy = false;
  autoDeposit = readStoredAuto();
  statusMessage: string | null = null;
  statusKind: 'ok' | 'err' | null = null;

  private send: ((payload: Uint8Array) => void) | null = null;
  private knownBagJewels = new Map<number, string>();
  private queuedAutoSlots = new Set<number>();
  private autoFlushTimer: ReturnType<typeof setTimeout> | null = null;
  private withdrawSuppressUntil = 0;
  private seededForHero = '';
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  private disposers: (() => void)[] = [];

  constructor() {
    makeObservable(this, {
      balances: observable,
      selectedId: observable,
      synced: observable,
      busy: observable,
      autoDeposit: observable,
      statusMessage: observable,
      statusKind: observable,
    });
  }

  attach(send: (payload: Uint8Array) => void): void {
    this.send = send;
    this.withdrawSuppressUntil = 0;
    this.clearTimers();
    this.queuedAutoSlots.clear();
    for (const dispose of this.disposers) dispose();
    this.disposers = [];

    // Reset state whenever the active character changes.
    this.disposers.push(
      reaction(
        () => Hero.name,
        name => {
          this.knownBagJewels.clear();
          this.queuedAutoSlots.clear();
          this.clearTimers();
          this.seededForHero = '';
          runInAction(() => {
            this.synced = false;
            this.busy = false;
            this.statusMessage = null;
            this.statusKind = null;
          });
          if (name) {
            this.snapshotBagJewels();
            this.seededForHero = name;
            this.sync();
            // Hero.name is assigned at character select before EnteredWorld completes;
            // retry Sync briefly until the first balance frame arrives.
            this.scheduleSyncRetry(name);
          }
        },
        { fireImmediately: true }
      )
    );

    // Watch inventory bag slots for newly picked-up jewels when auto-deposit is enabled.
    this.disposers.push(
      reaction(
        () => {
          const out: string[] = [];
          for (let slot = InventoryConstants.EquippableSlotsCount; slot < InventoryConstants.FirstStoreItemSlotIndex; slot++) {
            const item = Hero.items[slot];
            out.push(item ? itemFingerprint(item) : '');
          }
          return out.join('|');
        },
        () => this.onInventoryChanged()
      )
    );
  }

  select(id: number): void {
    if (id < 0 || id >= JEWEL_BANK_CATALOG.length) return;
    runInAction(() => {
      this.selectedId = id;
    });
  }

  toggleAutoDeposit(): void {
    runInAction(() => {
      this.autoDeposit = !this.autoDeposit;
      writeStoredAuto(this.autoDeposit);
      this.statusMessage = this.autoDeposit ? 'Auto-deposit ON (1.5s batch)' : 'Auto-deposit OFF';
      this.statusKind = 'ok';
    });
    if (this.autoDeposit) {
      this.snapshotBagJewels();
    } else {
      this.queuedAutoSlots.clear();
      if (this.autoFlushTimer) {
        clearTimeout(this.autoFlushTimer);
        this.autoFlushTimer = null;
      }
    }
  }

  sync(): void {
    if (!this.send || !Hero.name) return;
    this.send(encodeSync());
  }

  depositSlot(slot: number): boolean {
    if (!this.send || !Hero.name) return false;
    if (slot < InventoryConstants.EquippableSlotsCount || slot >= InventoryConstants.FirstStoreItemSlotIndex) return false;
    const item = Hero.items[slot];
    if (!classifyJewelItem(item)) return false;

    this.queuedAutoSlots.delete(slot);
    runInAction(() => {
      this.busy = true;
      this.statusMessage = null;
      this.statusKind = null;
    });
    this.send(encodeDepositSlot(slot));
    return true;
  }

  depositAll(): void {
    if (!this.send || !Hero.name) return;
    this.queuedAutoSlots.clear();
    if (this.autoFlushTimer) {
      clearTimeout(this.autoFlushTimer);
      this.autoFlushTimer = null;
    }
    runInAction(() => {
      this.busy = true;
      this.statusMessage = null;
      this.statusKind = null;
    });
    this.send(encodeDepositAll());
  }

  withdraw(jewelId: number, mode: WithdrawMode, count = 1): void {
    if (!this.send || !Hero.name) return;
    const needed = mode === WithdrawMode.Loose ? count : mode * 10;
    if ((this.balances[jewelId] ?? 0) < needed) {
      runInAction(() => {
        this.statusMessage = 'Not enough jewels in bank.';
        this.statusKind = 'err';
      });
      return;
    }

    this.withdrawSuppressUntil = Date.now() + WITHDRAW_SUPPRESS_MS;
    runInAction(() => {
      this.busy = true;
      this.statusMessage = null;
      this.statusKind = null;
    });
    this.send(encodeWithdraw(jewelId, mode, count));
  }

  onPacket(payload: Uint8Array): void {
    const resp = decodeResponse(payload);
    if (!resp) return;

    runInAction(() => {
      // Rate-limited responses carry count=0 (no DB read); preserve existing balances.
      if (resp.status !== JewelBankStatus.RateLimited && payload[2] > 0) {
        this.balances = resp.balances;
        this.synced = true;
      }
      this.busy = false;
      const err = statusText(resp.status);
      if (err) {
        this.statusMessage = err;
        this.statusKind = 'err';
      } else {
        this.statusMessage = null;
        this.statusKind = null;
      }
    });
  }

  private clearTimers(): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (this.autoFlushTimer) {
      clearTimeout(this.autoFlushTimer);
      this.autoFlushTimer = null;
    }
  }

  private scheduleSyncRetry(heroName: string, attempt = 0): void {
    if (this.syncTimer) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
    if (attempt >= 5) return;
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      if (!this.synced && Hero.name === heroName) {
        this.sync();
        this.scheduleSyncRetry(heroName, attempt + 1);
      }
    }, 1000);
  }

  private scheduleAutoFlush(): void {
    if (this.autoFlushTimer) {
      clearTimeout(this.autoFlushTimer);
    }
    this.autoFlushTimer = setTimeout(() => {
      this.autoFlushTimer = null;
      this.flushAutoQueue();
    }, AUTO_BATCH_DEBOUNCE_MS);
  }

  private flushAutoQueue(): void {
    if (!this.send || !Hero.name || !this.autoDeposit || this.queuedAutoSlots.size === 0) {
      this.queuedAutoSlots.clear();
      return;
    }

    // Re-check every queued slot against current inventory before sending one batch packet.
    const validSlots: number[] = [];
    for (const slot of this.queuedAutoSlots) {
      if (slot < InventoryConstants.EquippableSlotsCount || slot >= InventoryConstants.FirstStoreItemSlotIndex) continue;
      if (classifyJewelItem(Hero.items[slot])) {
        validSlots.push(slot);
      }
    }
    this.queuedAutoSlots.clear();

    if (validSlots.length > 0) {
      this.send(encodeDepositSlots(validSlots));
    }
  }

  private snapshotBagJewels(): void {
    this.knownBagJewels.clear();
    for (let slot = InventoryConstants.EquippableSlotsCount; slot < InventoryConstants.FirstStoreItemSlotIndex; slot++) {
      const item = Hero.items[slot];
      if (item && classifyJewelItem(item)) {
        this.knownBagJewels.set(slot, itemFingerprint(item));
      }
    }
  }

  private onInventoryChanged(): void {
    if (!Hero.name) return;
    if (this.seededForHero !== Hero.name) {
      this.snapshotBagJewels();
      this.seededForHero = Hero.name;
      return;
    }

    const now = Date.now();
    const suppressing = now < this.withdrawSuppressUntil;
    const current = new Map<number, string>();
    let queuedAny = false;

    for (let slot = InventoryConstants.EquippableSlotsCount; slot < InventoryConstants.FirstStoreItemSlotIndex; slot++) {
      const item = Hero.items[slot];
      if (!item || !classifyJewelItem(item)) {
        this.queuedAutoSlots.delete(slot);
        continue;
      }

      const fp = itemFingerprint(item);
      current.set(slot, fp);

      if (!this.autoDeposit || suppressing) continue;

      const prev = this.knownBagJewels.get(slot);
      if (prev !== fp) {
        this.queuedAutoSlots.add(slot);
        queuedAny = true;
      }
    }

    this.knownBagJewels = current;
    if (queuedAny) {
      this.scheduleAutoFlush();
    }
  }
}

export const JewelBank = new JewelBankState();
