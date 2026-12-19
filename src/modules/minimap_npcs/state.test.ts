import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runInAction } from 'mobx';
import { MinimapMarkerKind } from '@/controllers/terrain/minimapData';
import { OP_REQUEST_CURRENT_MAP, RESP_MAP_NPCS } from './protocol';

vi.stubGlobal('location', {
  hostname: 'localhost',
  protocol: 'http:',
  pathname: '/online',
  search: '',
  href: 'http://localhost:5173/online',
});

let Hero: typeof import('../hero').Hero;
let MinimapNpcs: typeof import('./state').MinimapNpcs;

beforeAll(async () => {
  ({ Hero } = await import('../hero'));
  ({ MinimapNpcs } = await import('./state'));
}, 20_000);

function makeResponse(mapNumber: number, npcs: { x: number; y: number; name: string }[]): Uint8Array {
  const enc = new TextEncoder();
  const entries = npcs.map(n => ({ ...n, bytes: enc.encode(n.name) }));
  const total = 5 + entries.reduce((sum, e) => sum + 3 + e.bytes.length, 0);
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  buf[0] = RESP_MAP_NPCS;
  view.setUint16(1, mapNumber, true);
  view.setUint16(3, entries.length, true);
  let offset = 5;
  for (const e of entries) {
    buf[offset++] = e.x;
    buf[offset++] = e.y;
    buf[offset++] = e.bytes.length;
    buf.set(e.bytes, offset);
    offset += e.bytes.length;
  }
  return buf;
}

describe('MinimapNpcsState', () => {
  beforeEach(() => {
    runInAction(() => {
      Hero.name = '';
    });
    MinimapNpcs.reset();
  });

  it('caches decoded markers, notifies subscribers, and preserves snapshot identity', () => {
    const sent: Uint8Array[] = [];
    MinimapNpcs.attach(p => sent.push(p));

    const listener = vi.fn();
    const unsubscribe = MinimapNpcs.subscribe(listener);

    expect(MinimapNpcs.getMarkers(0)).toBeUndefined();

    MinimapNpcs.onPacket(makeResponse(0, [{ x: 123, y: 135, name: 'Alex (MG Shop)' }]));

    expect(listener).toHaveBeenCalledTimes(1);
    const firstSnap = MinimapNpcs.getMarkers(0);
    const secondSnap = MinimapNpcs.getMarkers(0);
    // useSyncExternalStore requires referential stability when unchanged
    expect(firstSnap).toBe(secondSnap);
    expect(firstSnap).toEqual([
      { kind: MinimapMarkerKind.Npc, x: 123, y: 135, rotation: 0, name: 'Alex (MG Shop)' },
    ]);

    // Malformed packets are ignored without notifying listeners
    MinimapNpcs.onPacket(new Uint8Array([0x99]));
    expect(listener).toHaveBeenCalledTimes(1);

    unsubscribe();
  });

  it('requests uncached maps with cooldown and skips already-cached maps', () => {
    const sent: Uint8Array[] = [];
    MinimapNpcs.attach(p => sent.push(p));

    // Not logged in -> does not send
    MinimapNpcs.requestMap(2);
    expect(sent).toHaveLength(0);

    // Login triggers safety-net request once
    runInAction(() => {
      Hero.name = 'Tester';
    });
    expect(sent).toHaveLength(1);
    expect([...sent[0]]).toEqual([OP_REQUEST_CURRENT_MAP]);

    // First explicit request for map 2 sends; immediate second call is throttled by cooldown
    MinimapNpcs.requestMap(2);
    MinimapNpcs.requestMap(2);
    expect(sent).toHaveLength(2);

    // Once map 2 is cached, further requests for map 2 do not send
    MinimapNpcs.onPacket(makeResponse(2, []));
    MinimapNpcs.requestMap(2);
    expect(sent).toHaveLength(2);
  });

  it('clears cached markers on logout so reconnecting fetches fresh DB spawns', () => {
    const sent: Uint8Array[] = [];
    MinimapNpcs.attach(p => sent.push(p));
    runInAction(() => {
      Hero.name = 'Tester';
    });

    MinimapNpcs.onPacket(makeResponse(0, [{ x: 116, y: 141, name: 'Hanzo' }]));
    expect(MinimapNpcs.getMarkers(0)).toHaveLength(1);

    runInAction(() => {
      Hero.name = '';
    });
    expect(MinimapNpcs.getMarkers(0)).toBeUndefined();
  });
});
