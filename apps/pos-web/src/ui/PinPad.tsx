import { useState } from 'react';
import { useI18n } from './i18n.js';

/** PIN-Eingabe mit großen Tasten (NFR-004); die PIN wird nie angezeigt oder gespeichert */
export function PinPad({ onSubmit, busy, error }: { onSubmit: (pin: string) => void; busy?: boolean; error?: string | null }) {
  const { t } = useI18n();
  const [pin, setPin] = useState('');
  const press = (d: string) => setPin((p) => (p.length < 6 ? p + d : p));
  const submit = () => {
    if (pin.length >= 4 && !busy) {
      onSubmit(pin);
      setPin('');
    }
  };
  return (
    <div className="mx-auto w-full max-w-xs">
      <div className="mb-3 flex h-12 items-center justify-center gap-3" aria-live="polite" aria-label={t('pos.login.pinLength', { n: pin.length })}>
        {Array.from({ length: 6 }, (_, i) => (
          <span key={i} className={`h-4 w-4 rounded-full ${i < pin.length ? 'bg-white' : 'bg-gray-700'}`} />
        ))}
      </div>
      {error ? (
        <p role="alert" className="mb-3 text-center text-red-400">
          {error}
        </p>
      ) : null}
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} type="button" className="h-16 rounded-xl bg-gray-800 text-2xl font-semibold active:bg-gray-600" onClick={() => press(d)}>
            {d}
          </button>
        ))}
        <button type="button" className="h-16 rounded-xl bg-gray-800 text-lg active:bg-gray-600" onClick={() => setPin((p) => p.slice(0, -1))} aria-label={t('pos.login.delete')}>
          ⌫
        </button>
        <button type="button" className="h-16 rounded-xl bg-gray-800 text-2xl font-semibold active:bg-gray-600" onClick={() => press('0')}>
          0
        </button>
        <button type="button" className="h-16 rounded-xl bg-emerald-700 text-lg font-semibold disabled:opacity-40 active:bg-emerald-600" disabled={pin.length < 4 || busy} onClick={submit}>
          {t('pos.common.ok')}
        </button>
      </div>
    </div>
  );
}
