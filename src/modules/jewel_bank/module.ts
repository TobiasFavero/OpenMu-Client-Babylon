import { defineModule } from '../module';
import { JewelBankWindow } from './JewelBankWindow';
import { JEWEL_BANK_MODULE_ID } from './protocol';
import { JewelBank } from './state';

export default defineModule({
  id: 'jewel_bank',
  install(api) {
    if (!api) return;

    api.registerText('en', {
      [`${JEWEL_BANK_MODULE_ID}.title`]: 'Jewel Bank',
    });
    api.registerText('es', {
      [`${JEWEL_BANK_MODULE_ID}.title`]: 'Banco de Joyas',
    });

    api.registerWindow({
      id: 'main',
      title: `${JEWEL_BANK_MODULE_ID}.title`,
      hotKey: 'KeyJ',
      draw: JewelBankWindow,
    });

    api.onPacket(payload => JewelBank.onPacket(payload));
    JewelBank.attach(payload => api.sendPacket(payload));
  },
});
