import { useState } from 'react';
import { Dialog } from './Dialog.js';
import { PinPad } from './PinPad.js';
import { errorText, useI18n } from './i18n.js';

/** Manager-Freigabe mit PIN einer anderen Person (POS-016); die PIN prüft nur die Bridge */
export function ApprovalDialog({ staff, selfId, onApprove, onClose }: { staff: { employeeId: string; displayName: string }[]; selfId: string; onApprove: (employeeId: string, pin: string) => Promise<string | null>; onClose: () => void }) {
  const { t } = useI18n();
  const [who, setWho] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog title={t('pos.approval.title')} onClose={onClose}>
      <p className="mb-3 text-gray-300">{t('pos.approval.hint')}</p>
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-3">
        {staff
          .filter((s) => s.employeeId !== selfId)
          .map((s) => (
            <button key={s.employeeId} type="button" aria-pressed={who === s.employeeId} onClick={() => setWho(s.employeeId)} className={`min-h-14 rounded-xl ${who === s.employeeId ? 'bg-sky-700' : 'bg-gray-800'}`}>
              {s.displayName}
            </button>
          ))}
      </div>
      {who ? (
        <PinPad
          busy={busy}
          error={error ? errorText(t, error) : null}
          onSubmit={async (pin) => {
            setBusy(true);
            const err = await onApprove(who, pin);
            setBusy(false);
            if (err) setError(err);
          }}
        />
      ) : null}
      <button type="button" onClick={onClose} className="mt-4 h-12 w-full rounded-xl bg-gray-800">
        {t('pos.common.cancel')}
      </button>
    </Dialog>
  );
}
