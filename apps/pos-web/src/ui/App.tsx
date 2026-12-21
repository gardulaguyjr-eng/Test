import { uuidv7, type Command, type CommandEnvelope } from '@boho/domain';
import { isUiLocale, UI_LOCALES, type UiLocale } from '@boho/translations';
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { CatalogView } from '../core/catalog.js';
import type { PosController } from '../core/controller.js';
import { ApprovalDialog } from './ApprovalDialog.js';
import { Dialog } from './Dialog.js';
import { Floor } from './Floor.js';
import { Login } from './Login.js';
import { OrderScreen } from './OrderScreen.js';
import { Setup } from './Setup.js';
import { StatusBar } from './StatusBar.js';
import { I18nContext, errorText, makeT } from './i18n.js';

const LOCALE_KEY = 'boho-pos-locale';

export function App({ controller }: { controller: PosController }) {
  const s = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const [locale, setLocale] = useState<UiLocale>(() => {
    const v = localStorage.getItem(LOCALE_KEY);
    return isUiLocale(v) ? v : 'fr';
  });
  const t = useMemo(() => makeT(locale), [locale]);
  const catalog = useMemo(() => (s.catalog ? new CatalogView(s.catalog, locale) : null), [s.catalog, locale]);
  const [screen, setScreen] = useState<{ kind: 'floor' } | { kind: 'order'; orderId: string }>({ kind: 'floor' });
  const [approval, setApproval] = useState<{ envelope: CommandEnvelope; resolve: (err: string | null) => void } | null>(null);
  const [outboxOpen, setOutboxOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    document.documentElement.lang = locale;
    localStorage.setItem(LOCALE_KEY, locale);
  }, [locale]);
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  // automatische Abmeldung nach Inaktivität (AUTH-013, NFR-011)
  useEffect(() => {
    if (!s.session) return;
    let timer = setTimeout(() => void controller.logout(), s.session.idleTimeoutSeconds * 1000);
    const reset = () => {
      clearTimeout(timer);
      timer = setTimeout(() => void controller.logout(), s.session!.idleTimeoutSeconds * 1000);
    };
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [s.session, controller]);
  useEffect(() => {
    if (!s.session) setScreen({ kind: 'floor' });
  }, [s.session]);

  const issue = async (c: Command): Promise<string | null> => {
    const r = await controller.issue(c);
    if (r.status === 'queued') return null;
    if (r.status === 'error') return r.code;
    return new Promise((resolve) => setApproval({ envelope: r.envelope, resolve }));
  };

  const content = () => {
    if (s.phase === 'loading') return <p className="p-6">{t('pos.common.loading')}</p>;
    if (s.phase === 'unpaired') return <Setup onPair={(code) => controller.pair(code)} initialError={s.error} />;
    if (s.phase === 'login' || !s.session) {
      return (
        <>
          <Login staff={s.staff} onLogin={(id, pin) => controller.login(id, pin)} notice={s.error} />
          <div className="flex justify-center gap-2 p-4" role="group" aria-label={t('pos.common.language')}>
            {UI_LOCALES.map((l) => (
              <button key={l} type="button" aria-pressed={l === locale} onClick={() => setLocale(l)} className={`min-h-11 rounded-lg px-4 ${l === locale ? 'bg-sky-700' : 'bg-gray-800'}`}>
                {t(`common.locales.${l}`)}
              </button>
            ))}
          </div>
        </>
      );
    }
    if (!s.view || !catalog || !s.bridge) return <p className="p-6">{t('pos.common.loading')}</p>;
    const view = s.view;
    if (screen.kind === 'order') {
      const order = view.orders[screen.orderId];
      if (!order || order.status !== 'OPEN') return <p className="p-6">{t('pos.common.loading')}</p>;
      const tableNames = order.tableIds.map((id) => catalog.catalog.tables.find((x) => x.id === id)?.name ?? '?').join(' + ');
      return <OrderScreen key={order.orderId} order={order} catalog={catalog} soldOut={s.bridge.soldOut} permissions={s.session.permissions} tableNames={tableNames} issue={issue} onSoldOut={(id, v) => controller.setSoldOut(id, v)} onBack={() => setScreen({ kind: 'floor' })} />;
    }
    return (
      <Floor
        view={view}
        catalog={catalog}
        now={now}
        onTable={async (key) => {
          if (key.startsWith('order:')) return setScreen({ kind: 'order', orderId: key.slice(6) });
          const open = (view.tables[key]?.orderIds ?? []).find((id) => view.orders[id]?.status === 'OPEN');
          if (open) return setScreen({ kind: 'order', orderId: open });
          const orderId = uuidv7();
          const err = await issue({ type: 'order.open', orderId, serviceType: 'TABLE', tableIds: [key], guestCount: null, customerName: null, pickupAt: null });
          if (!err) setScreen({ kind: 'order', orderId });
        }}
        onCounter={async () => {
          const orderId = uuidv7();
          const err = await issue({ type: 'order.open', orderId, serviceType: 'COUNTER', tableIds: [], guestCount: null, customerName: null, pickupAt: null });
          if (!err) setScreen({ kind: 'order', orderId });
        }}
        onClean={(tableId) => void issue({ type: 'table.setStatus', tableId, status: 'FREE' })}
      />
    );
  };

  return (
    <I18nContext.Provider value={{ t, locale }}>
      <div className="flex h-dvh flex-col">
        {s.phase !== 'unpaired' && s.phase !== 'loading' ? <StatusBar s={s} onLogout={s.session ? () => void controller.logout() : undefined} onOutbox={() => setOutboxOpen(true)} /> : null}
        <div className="min-h-0 flex-1">{content()}</div>
      </div>
      {approval && s.session ? (
        <ApprovalDialog
          staff={s.staff}
          selfId={s.session.employee.employeeId}
          onClose={() => (approval.resolve('APPROVAL_CANCELLED'), setApproval(null))}
          onApprove={async (employeeId, pin) => {
            const err = await controller.approve(approval.envelope, employeeId, pin);
            if (err === 'AUTH_PIN_INVALID' || err === 'AUTH_PIN_LOCKED') return err;
            approval.resolve(err);
            setApproval(null);
            return null;
          }}
        />
      ) : null}
      {outboxOpen ? (
        <Dialog title={t('pos.outbox.title')} onClose={() => setOutboxOpen(false)}>
          {s.outbox.filter((e) => e.state !== 'accepted').length === 0 ? <p className="mb-4 text-gray-300">{t('pos.outbox.empty')}</p> : null}
          <ul className="mb-4 space-y-2" data-testid="outbox-list">
            {s.outbox
              .filter((e) => e.state !== 'accepted')
              .map((e) => (
                <li key={e.envelope.eventId} className="rounded-xl bg-gray-800 p-3">
                  <div className="font-semibold">{t(`pos.outbox.command.${e.envelope.command.type.replace('.', '_')}`)}</div>
                  <div className="text-sm text-gray-300">{e.state === 'pending' ? t('pos.outbox.pending', { attempts: e.attempts }) : errorText(t, e.error?.code ?? 'UNKNOWN')}</div>
                  {e.state === 'rejected' ? (
                    <div className="mt-2 flex gap-2">
                      {e.error?.code === 'APPROVAL_REQUIRED' && s.session ? (
                        <button type="button" className="min-h-11 rounded-lg bg-sky-700 px-3" onClick={() => (setOutboxOpen(false), setApproval({ envelope: e.envelope, resolve: () => undefined }))}>
                          {t('pos.approval.request')}
                        </button>
                      ) : null}
                      <button type="button" className="min-h-11 rounded-lg bg-gray-700 px-3" onClick={() => void controller.dismiss(e.envelope.eventId)}>
                        {t('pos.outbox.dismiss')}
                      </button>
                    </div>
                  ) : null}
                </li>
              ))}
          </ul>
          <button type="button" onClick={() => setOutboxOpen(false)} className="h-12 w-full rounded-xl bg-gray-800">
            {t('pos.common.close')}
          </button>
        </Dialog>
      ) : null}
    </I18nContext.Provider>
  );
}
