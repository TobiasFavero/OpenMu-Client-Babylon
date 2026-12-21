import './style.less';
import { useEffect } from 'react';
import { observer } from 'mobx-react-lite';
import { ItemIcon } from '@/controllers/interface/components/item_icon';
import { JEWEL_BANK_CATALOG, WithdrawMode } from './protocol';
import { JewelBank } from './state';

export const JewelBankWindow = observer(() => {
  useEffect(() => {
    JewelBank.sync();
  }, []);

  const selected = JEWEL_BANK_CATALOG[JewelBank.selectedId] ?? JEWEL_BANK_CATALOG[0];
  const selectedBalance = JewelBank.balances[selected.id] ?? 0;

  return (
    <div className="jewel-bank-body" data-no-drag="true">
      <div className="jb-toolbar">
        <button
          type="button"
          className="jb-btn"
          disabled={JewelBank.busy}
          onClick={() => JewelBank.depositAll()}
          title="Deposit all loose and packed jewels from inventory"
        >
          Deposit All
        </button>
        <button
          type="button"
          className={`jb-btn jb-btn-auto${JewelBank.autoDeposit ? ' is-on' : ''}`}
          onClick={() => JewelBank.toggleAutoDeposit()}
          title="Automatically deposit newly picked up jewels"
        >
          Auto: {JewelBank.autoDeposit ? 'ON' : 'OFF'}
        </button>
        <button
          type="button"
          className="jb-btn"
          disabled={JewelBank.busy}
          onClick={() => JewelBank.sync()}
          title="Refresh jewel balances"
        >
          Sync
        </button>
      </div>

      <div className="jb-list">
        {JEWEL_BANK_CATALOG.map(entry => {
          const count = JewelBank.balances[entry.id] ?? 0;
          const isSelected = JewelBank.selectedId === entry.id;
          return (
            <div
              key={entry.id}
              className={`jb-row${isSelected ? ' is-selected' : ''}`}
              onClick={() => JewelBank.select(entry.id)}
              title={entry.name}
            >
              <span className="jb-icon">
                <ItemIcon item={entry.iconItem} />
              </span>
              <span className="jb-name">{entry.shortName}</span>
              <span className="jb-count">{count.toLocaleString('en-US')}</span>
              <button
                type="button"
                className="jb-btn jb-quick"
                disabled={JewelBank.busy || count < 1}
                onClick={e => {
                  e.stopPropagation();
                  JewelBank.select(entry.id);
                  JewelBank.withdraw(entry.id, WithdrawMode.Loose, 1);
                }}
                title={`Withdraw 1 ${entry.name}`}
              >
                -1
              </button>
            </div>
          );
        })}
      </div>

      <div className="jb-split">
        <div className="jb-split-header">
          <span>{selected.shortName}</span>
          <span>{selectedBalance.toLocaleString('en-US')}</span>
        </div>
        <div className="jb-split-grid">
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || selectedBalance < 1}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Loose, 1)}
          >
            -1
          </button>
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || selectedBalance < 5}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Loose, 5)}
          >
            -5
          </button>
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || selectedBalance < 10}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Loose, 10)}
          >
            -10
          </button>
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || !selected.hasPackedBundle || selectedBalance < 10}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Packed10, 1)}
            title="Withdraw as 1-slot +10 bundle"
          >
            Pack 10
          </button>
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || !selected.hasPackedBundle || selectedBalance < 20}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Packed20, 1)}
            title="Withdraw as 1-slot +20 bundle"
          >
            Pack 20
          </button>
          <button
            type="button"
            className="jb-btn"
            disabled={JewelBank.busy || !selected.hasPackedBundle || selectedBalance < 30}
            onClick={() => JewelBank.withdraw(selected.id, WithdrawMode.Packed30, 1)}
            title="Withdraw as 1-slot +30 bundle"
          >
            Pack 30
          </button>
        </div>
        <div className={`jb-status${JewelBank.statusKind ? ` is-${JewelBank.statusKind}` : ''}`}>
          {JewelBank.statusMessage ?? 'Press J or right-click jewels while open'}
        </div>
      </div>
    </div>
  );
});
