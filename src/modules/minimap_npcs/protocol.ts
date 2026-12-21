import { MinimapMarkerKind, type MinimapMarker } from '@/controllers/terrain/minimapData';

export const MINIMAP_NPCS_MODULE_ID = 'minimap_npcs';

export const OP_REQUEST_CURRENT_MAP = 0x01;
export const RESP_MAP_NPCS = 0x01;
export const RESP_MAP_MARKERS = 0x02;

export type MapNpcsResponse = {
  readonly mapNumber: number;
  readonly markers: readonly MinimapMarker[];
};

const utf8Decoder = new TextDecoder('utf-8');

export function encodeRequestMapNpcs(): Uint8Array {
  return new Uint8Array([OP_REQUEST_CURRENT_MAP]);
}

/**
 * Decodes a server `minimap_npcs` response frame:
 * - v1 (`0x01`): `[0x01:u8][mapNumber:u16LE][count:u16LE][ (x:u8, y:u8, nameLen:u8, utf8Name[nameLen]) * count ]`
 * - v2 (`0x02`): `[0x02:u8][mapNumber:u16LE][count:u16LE][ (kind:u8, x:u8, y:u8, badge:u8, textLen:u16LE, utf8Text[textLen]) * count ]`
 */
export function decodeMapNpcsResponse(payload: Uint8Array): MapNpcsResponse | null {
  if (payload.length < 5) {
    return null;
  }

  const opcode = payload[0];
  if (opcode !== RESP_MAP_NPCS && opcode !== RESP_MAP_MARKERS) {
    return null;
  }

  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const mapNumber = view.getUint16(1, true);
  const count = view.getUint16(3, true);
  const markers: MinimapMarker[] = [];

  let offset = 5;
  if (opcode === RESP_MAP_NPCS) {
    for (let i = 0; i < count; i++) {
      if (offset + 3 > payload.length) {
        return null;
      }

      const x = payload[offset++];
      const y = payload[offset++];
      const nameLen = payload[offset++];

      if (offset + nameLen > payload.length) {
        return null;
      }

      const name = utf8Decoder.decode(payload.subarray(offset, offset + nameLen)).trim();
      offset += nameLen;

      markers.push({
        kind: MinimapMarkerKind.Npc,
        x,
        y,
        rotation: 0,
        name,
      });
    }
  } else {
    for (let i = 0; i < count; i++) {
      if (offset + 6 > payload.length) {
        return null;
      }

      const kind = payload[offset++];
      const x = payload[offset++];
      const y = payload[offset++];
      const badge = payload[offset++];
      const textLen = view.getUint16(offset, true);
      offset += 2;

      if (offset + textLen > payload.length) {
        return null;
      }

      const name = utf8Decoder.decode(payload.subarray(offset, offset + textLen)).trim();
      offset += textLen;

      markers.push(
        badge > 0
          ? { kind, x, y, rotation: 0, name, badge }
          : { kind, x, y, rotation: 0, name }
      );
    }
  }

  return { mapNumber, markers };
}

/**
 * Replaces static `.bmd` NPC markers with the live server markers (NPCs and farming spots)
 * while preserving non-NPC `.bmd` markers (such as map exit portals). When `serverNpcMarkers`
 * is `undefined` (e.g. a server without `minimap_npcs`), the original `.bmd` markers are preserved.
 */
export function mergeMinimapMarkers(
  bmdMarkers: readonly MinimapMarker[],
  serverNpcMarkers: readonly MinimapMarker[] | undefined
): MinimapMarker[] {
  if (serverNpcMarkers === undefined) {
    return [...bmdMarkers];
  }

  const nonNpcMarkers = bmdMarkers.filter(m => m.kind !== MinimapMarkerKind.Npc);
  return [...nonNpcMarkers, ...serverNpcMarkers];
}
