import { defineModule } from '../module';
import { MINIMAP_NPCS_MODULE_ID } from './protocol';
import { MinimapNpcs } from './state';

export default defineModule({
  id: MINIMAP_NPCS_MODULE_ID,
  install(api) {
    if (!api) return;

    api.onPacket(payload => MinimapNpcs.onPacket(payload));
    MinimapNpcs.attach(payload => api.sendPacket(payload));
  },
});
