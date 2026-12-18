import { reaction } from 'mobx';
import type { MinimapMarker } from '@/controllers/terrain/minimapData';
import { Hero } from '../hero';
import { decodeMapNpcsResponse, encodeRequestMapNpcs } from './protocol';

const REQUEST_COOLDOWN_MS = 2000;

class MinimapNpcsState {
  private byMap = new Map<number, MinimapMarker[]>();
  private listeners = new Set<() => void>();
  private send: ((payload: Uint8Array) => void) | null = null;
  private lastRequestedAt = new Map<number, number>();
  private disposers: (() => void)[] = [];

  attach(send: (payload: Uint8Array) => void): void {
    this.send = send;
    for (const dispose of this.disposers) dispose();
    this.disposers = [];

    // Clear cached server markers on logout/character select, and request current map on login
    // as a safety net alongside the server's proactive map-entry push.
    this.disposers.push(
      reaction(
        () => Hero.name,
        name => {
          if (!name) {
            this.reset();
          } else if (this.send) {
            this.send(encodeRequestMapNpcs());
          }
        },
        { fireImmediately: true }
      )
    );
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getMarkers(mapNumber: number): readonly MinimapMarker[] | undefined {
    return this.byMap.get(mapNumber);
  }

  requestMap(mapNumber: number): void {
    if (!this.send || !Hero.name) return;
    if (this.byMap.has(mapNumber)) return;

    const now = Date.now();
    const prev = this.lastRequestedAt.get(mapNumber) ?? 0;
    if (now - prev < REQUEST_COOLDOWN_MS) return;

    this.lastRequestedAt.set(mapNumber, now);
    this.send(encodeRequestMapNpcs());
  }

  onPacket(payload: Uint8Array): void {
    const response = decodeMapNpcsResponse(payload);
    if (!response) return;

    this.byMap.set(response.mapNumber, [...response.markers]);
    this.emit();
  }

  reset(): void {
    if (this.byMap.size === 0 && this.lastRequestedAt.size === 0) return;
    this.byMap.clear();
    this.lastRequestedAt.clear();
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

export const MinimapNpcs = new MinimapNpcsState();
