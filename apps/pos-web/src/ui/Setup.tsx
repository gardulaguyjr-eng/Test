import { useState } from 'react';
import { errorText, useI18n } from './i18n.js';

/** Ersteinrichtung: Kopplungscode aus dem Backoffice eingeben (AUTH-010) */
export function Setup({ onPair, initialError }: { onPair: (code: string) => Promise<string | null>; initialError: string | null }) {
  const { t } = useI18n();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const supported = typeof crypto !== 'undefined' && Boolean(crypto.subtle);
  return (
    <main className="mx-auto mt-16 max-w-md p-6">
      <h1 className="mb-2 text-2xl font-semibold">{t('pos.setup.title')}</h1>
      <p className="mb-6 text-gray-300">{t('pos.setup.hint')}</p>
      {!supported ? (
        <p role="alert" className="text-red-400">
          {t('pos.setup.insecure')}
        </p>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            const err = await onPair(code);
            setBusy(false);
            setError(err);
          }}
        >
          <label className="mb-2 block" htmlFor="pairing-code">
            {t('pos.setup.code')}
          </label>
          <input id="pairing-code" value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" autoCapitalize="characters" className="mb-4 h-14 w-full rounded-xl bg-gray-800 px-4 text-xl tracking-widest" />
          {error ? (
            <p role="alert" className="mb-4 text-red-400">
              {errorText(t, error)}
            </p>
          ) : null}
          <button type="submit" disabled={busy || code.trim().length < 4} className="h-14 w-full rounded-xl bg-emerald-700 text-lg font-semibold disabled:opacity-40">
            {t('pos.setup.pair')}
          </button>
        </form>
      )}
    </main>
  );
}
