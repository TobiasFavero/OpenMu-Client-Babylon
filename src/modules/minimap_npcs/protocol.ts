import { MinimapMarkerKind, type MinimapMarker } from '@/controllers/terrain/minimapData';

export const MINIMAP_NPCS_MODULE_ID = 'minimap_npcs';

export const OP_REQUEST_CURRENT_MAP = 0x01;
export const RESP_MAP_NPCS = 0x01;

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
 * `[RespMapNpcs:u8][mapNumber:u16LE][count:u16LE][ (x:u8, y:u8, nameLen:u8, utf8Name[nameLen]) * count ]`.
 */
export function decodeMapNpcsResponse(payload: Uint8Array): MapNpcsResponse | null {
  if (payload.length < 5 || payload[0] !== RESP_MAP_NPCS) {
    return null;
  }

  const view = new DataView(payload.buffer, payload.byteOffset, payload.byteLength);
  const mapNumber = view.getUint16(1, true);
  const count = view.getUint16(3, true);
  const markers: MinimapMarker[] = [];

  let offset = 5;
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

  return { mapNumber, markers };
}

/**
 * Replaces static `.bmd` NPC markers with the live server list while preserving
 * non-NPC markers (such as map exit portals). When `serverNpcMarkers` is `undefined`
 * (e.g. a server without `minimap_npcs`), the original `.bmd` markers are preserved.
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
