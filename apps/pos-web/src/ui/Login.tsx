import { useState } from 'react';
import { PinPad } from './PinPad.js';
import { errorText, useI18n } from './i18n.js';

/** Mitarbeiterwechsel per PIN am Gerät (AUTH-013), auch ohne Internet */
export function Login({ staff, onLogin, notice }: { staff: { employeeId: string; displayName: string }[]; onLogin: (employeeId: string, pin: string) => Promise<string | null>; notice: string | null }) {
  const { t } = useI18n();
  const [who, setWho] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="mb-4 text-2xl font-semibold">{t('pos.login.title')}</h1>
      {notice ? (
        <p role="status" className="mb-4 rounded-lg bg-amber-900 p-3">
          {errorText(t, notice)}
        </p>
      ) : null}
      {staff.length === 0 ? <p className="text-gray-300">{t('pos.login.noStaff')}</p> : null}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {staff.map((s) => (
          <button
            key={s.employeeId}
            type="button"
            aria-pressed={who === s.employeeId}
            onClick={() => (setWho(s.employeeId), setError(null))}
            className={`min-h-16 rounded-xl px-3 text-lg ${who === s.employeeId ? 'bg-sky-700' : 'bg-gray-800 active:bg-gray-700'}`}
          >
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
            const err = await onLogin(who, pin);
            setBusy(false);
            setError(err);
          }}
        />
      ) : null}
    </main>
  );
}
