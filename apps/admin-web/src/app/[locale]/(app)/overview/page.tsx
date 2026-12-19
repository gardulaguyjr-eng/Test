'use client';
import { useI18n } from '../../../../lib/i18n';
import { useSession } from '../../../../lib/session';

export default function OverviewPage() {
  const { t } = useI18n();
  const s = useSession();
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('overview.title')}</h1>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2">
        <dt className="font-medium">{t('overview.signedInAs')}</dt>
        <dd>{s.principal.email ?? s.principal.displayName}</dd>
        <dt className="font-medium">{t('overview.tenant')}</dt>
        <dd>{s.tenant?.name}</dd>
        <dt className="font-medium">{t('users.mfa')}</dt>
        <dd>{t(s.mfaEnabled ? 'common.yes' : 'common.no')}</dd>
      </dl>
      <h2 className="text-lg font-semibold">{t('overview.permissions')}</h2>
      <ul className="flex flex-wrap gap-2" data-testid="permissions">
        {s.permissions.map((p) => <li key={p} className="rounded bg-white px-2 py-1 font-mono text-xs ring-1 ring-slate-200">{p}</li>)}
      </ul>
    </section>
  );
}
