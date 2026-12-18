import { describe, expect, it } from 'vitest';
import { MinimapMarkerKind, type MinimapMarker } from '@/controllers/terrain/minimapData';
import {
  OP_REQUEST_CURRENT_MAP,
  RESP_MAP_NPCS,
  decodeMapNpcsResponse,
  encodeRequestMapNpcs,
  mergeMinimapMarkers,
} from './protocol';

function buildServerPayload(
  mapNumber: number,
  npcs: { x: number; y: number; name: string }[]
): Uint8Array {
  const encoder = new TextEncoder();
  const encoded = npcs.map(n => ({ ...n, bytes: encoder.encode(n.name) }));
  const total = 5 + encoded.reduce((acc, n) => acc + 3 + n.bytes.length, 0);
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  buf[0] = RESP_MAP_NPCS;
  view.setUint16(1, mapNumber, true);
  view.setUint16(3, encoded.length, true);
  let offset = 5;
  for (const n of encoded) {
    buf[offset++] = n.x;
    buf[offset++] = n.y;
    buf[offset++] = n.bytes.length;
    buf.set(n.bytes, offset);
    offset += n.bytes.length;
  }
  return buf;
}

describe('minimap_npcs protocol', () => {
  it('encodes the current-map request opcode', () => {
    expect([...encodeRequestMapNpcs()]).toEqual([OP_REQUEST_CURRENT_MAP]);
  });

  it('decodes active NPC markers with UTF-8 names', () => {
    const payload = buildServerPayload(0, [
      { x: 123, y: 135, name: 'Alex (Magic Gladiator Shop)' },
      { x: 116, y: 141, name: 'Hanzo (Dark Knight Shop)' },
    ]);

    const decoded = decodeMapNpcsResponse(payload);
    expect(decoded).toEqual({
      mapNumber: 0,
      markers: [
        {
          kind: MinimapMarkerKind.Npc,
          x: 123,
          y: 135,
          rotation: 0,
          name: 'Alex (Magic Gladiator Shop)',
        },
        {
          kind: MinimapMarkerKind.Npc,
          x: 116,
          y: 141,
          rotation: 0,
          name: 'Hanzo (Dark Knight Shop)',
        },
      ],
    });
  });

  it('decodes an empty NPC list as a valid empty array', () => {
    const decoded = decodeMapNpcsResponse(buildServerPayload(51, []));
    expect(decoded).toEqual({ mapNumber: 51, markers: [] });
  });

  it('rejects truncated or malformed payloads', () => {
    expect(decodeMapNpcsResponse(new Uint8Array([RESP_MAP_NPCS, 0]))).toBeNull();
    expect(decodeMapNpcsResponse(new Uint8Array([0x99, 0, 0, 0, 0]))).toBeNull();
    // Claims 1 NPC but provides no entry bytes
    expect(decodeMapNpcsResponse(new Uint8Array([RESP_MAP_NPCS, 0, 0, 1, 0]))).toBeNull();
    // Claims name length 10 with only 2 bytes present
    expect(
      decodeMapNpcsResponse(new Uint8Array([RESP_MAP_NPCS, 0, 0, 1, 0, 100, 100, 10, 65, 66]))
    ).toBeNull();
  });

  it('replaces static BMD NPCs with server NPCs while preserving portals', () => {
    const bmd: MinimapMarker[] = [
      { kind: MinimapMarkerKind.Npc, x: 131, y: 122, rotation: 0, name: 'Deleted NPC' },
      { kind: MinimapMarkerKind.Portal, x: 213, y: 247, rotation: 0, name: 'Devias' },
    ];
    const live: MinimapMarker[] = [
      { kind: MinimapMarkerKind.Npc, x: 123, y: 135, rotation: 0, name: 'Alex (MG Shop)' },
    ];

    expect(mergeMinimapMarkers(bmd, live)).toEqual([
      { kind: MinimapMarkerKind.Portal, x: 213, y: 247, rotation: 0, name: 'Devias' },
      { kind: MinimapMarkerKind.Npc, x: 123, y: 135, rotation: 0, name: 'Alex (MG Shop)' },
    ]);
  });

  it('removes all ghost BMD NPCs when the server confirms 0 NPCs on the map', () => {
    const bmd: MinimapMarker[] = [
      { kind: MinimapMarkerKind.Npc, x: 50, y: 50, rotation: 0, name: 'Ghost Guard' },
      { kind: MinimapMarkerKind.Portal, x: 200, y: 200, rotation: 0, name: 'Lorencia' },
    ];

    expect(mergeMinimapMarkers(bmd, [])).toEqual([
      { kind: MinimapMarkerKind.Portal, x: 200, y: 200, rotation: 0, name: 'Lorencia' },
    ]);
  });

  it('keeps static BMD markers unchanged when server markers are unavailable', () => {
    const bmd: MinimapMarker[] = [
      { kind: MinimapMarkerKind.Npc, x: 116, y: 141, rotation: 0, name: 'Hanzo' },
      { kind: MinimapMarkerKind.Portal, x: 213, y: 247, rotation: 0, name: 'Devias' },
    ];

    expect(mergeMinimapMarkers(bmd, undefined)).toEqual(bmd);
  });
});
