import { useState } from 'react';
import { Dialog } from './Dialog.js';
import { useI18n } from './i18n.js';

/** Storno einer gesendeten Position mit Pflichtgrund (POS-015, POS-016) */
export function VoidDialog({ name, maxQuantity, onConfirm, onClose }: { name: string; maxQuantity: number; onConfirm: (quantity: number, reason: string) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [quantity, setQuantity] = useState(maxQuantity);
  const [reason, setReason] = useState('');
  return (
    <Dialog title={t('pos.void.title', { name })} onClose={onClose}>
      <div className="mb-4 flex items-center gap-3">
        <span>{t('pos.product.quantity')}</span>
        <button type="button" className="h-12 w-12 rounded-xl bg-gray-800 text-2xl" onClick={() => setQuantity((q) => Math.max(1, q - 1))} aria-label={t('pos.order.decrease')}>
          −
        </button>
        <span className="w-8 text-center text-xl">{quantity}</span>
        <button type="button" className="h-12 w-12 rounded-xl bg-gray-800 text-2xl" onClick={() => setQuantity((q) => Math.min(maxQuantity, q + 1))} aria-label={t('pos.order.increase')}>
          +
        </button>
      </div>
      <label htmlFor="void-reason" className="mb-2 block">
        {t('pos.void.reason')}
      </label>
      <textarea id="void-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} rows={2} className="mb-4 w-full rounded-xl bg-gray-800 p-3" />
      <div className="flex gap-3">
        <button type="button" onClick={onClose} className="h-14 flex-1 rounded-xl bg-gray-800">
          {t('pos.common.cancel')}
        </button>
        <button type="button" disabled={reason.trim().length < 3} onClick={() => onConfirm(quantity, reason.trim())} className="h-14 flex-1 rounded-xl bg-red-700 font-semibold disabled:opacity-40">
          {t('pos.void.confirm')}
        </button>
      </div>
    </Dialog>
  );
}
