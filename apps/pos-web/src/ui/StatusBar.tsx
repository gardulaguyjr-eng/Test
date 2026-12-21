import { CLOCK_WARN_MS, type PosSnapshot } from '../core/controller.js';
import { formatTime } from '../core/format.js';
import { useI18n } from './i18n.js';

/**
 * Statusleiste (OFF-010): Verbindung zur Bridge, Cloud-Abgleich seit wann, ausstehende und
 * abgelehnte Befehle, Uhrabweichung. Farben werden immer zusätzlich mit Text erklärt (NFR-006).
 */
export function StatusBar({ s, onLogout, onOutbox }: { s: PosSnapshot; onLogout?: () => void; onOutbox: () => void }) {
  const { t, locale } = useI18n();
  const pending = s.outbox.filter((e) => e.state === 'pending').length;
  const rejected = s.outbox.filter((e) => e.state === 'rejected').length;
  const cloud = s.bridge?.cloud;
  const skew = s.clockOffsetMs !== null && Math.abs(s.clockOffsetMs) > CLOCK_WARN_MS;
  const pill = (ok: boolean) => `rounded-full px-3 py-1 ${ok ? 'bg-emerald-900 text-emerald-100' : 'bg-amber-800 text-amber-50'}`;
  return (
    <header className="flex flex-wrap items-center gap-2 border-b border-gray-800 bg-gray-900 px-3 py-2 text-sm" data-testid="status-bar">
      <span className={pill(s.connected)} data-testid="status-bridge">
        {s.connected ? t('pos.status.bridgeOnline') : t('pos.status.bridgeOffline')}
      </span>
      {cloud ? (
        <span className={pill(cloud.online)} data-testid="status-cloud">
          {cloud.online ? t('pos.status.cloudOnline') : cloud.since ? t('pos.status.cloudOfflineSince', { time: formatTime(cloud.since, locale) }) : t('pos.status.cloudOffline')}
        </span>
      ) : null}
      <button type="button" onClick={onOutbox} className={`${pill(pending === 0 && rejected === 0)} min-h-9`} data-testid="status-outbox">
        {rejected > 0 ? t('pos.status.rejected', { n: rejected }) : pending > 0 ? t('pos.status.pending', { n: pending }) : t('pos.status.allSent')}
      </button>
      {skew ? <span className={pill(false)}>{t('pos.status.clockSkew', { minutes: Math.round(Math.abs(s.clockOffsetMs!) / 60_000) })}</span> : null}
      <span className="ml-auto" />
      {s.session ? <span className="text-gray-300">{s.session.employee.displayName}</span> : null}
      {onLogout ? (
        <button type="button" onClick={onLogout} className="min-h-11 rounded-lg bg-gray-800 px-4 active:bg-gray-700">
          {t('pos.login.logout')}
        </button>
      ) : null}
    </header>
  );
}
