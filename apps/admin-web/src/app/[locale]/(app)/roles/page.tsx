'use client';
import { useEffect, useState } from 'react';
import { api } from '../../../../lib/api';
import { errorKey } from '../../../../lib/error-message';
import { useI18n } from '../../../../lib/i18n';
import { ErrorBox, Table } from '../../../../lib/ui';

interface Role {
  id: string;
  key: string;
  name: Record<string, string>;
  isSystem: boolean;
  requiresMfa: boolean;
  permissions: { key: string }[];
}

export default function RolesPage() {
  const { t, locale } = useI18n();
  const [items, setItems] = useState<Role[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ items: Role[] }>('GET', '/roles').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('roles.title')}</h1>
      <ErrorBox messageKey={error} />
      {items && (
        <Table head={[t('roles.key'), t('roles.name'), t('roles.system'), t('roles.requiresMfa'), t('roles.permissionCount')]} empty={items.length === 0}>
          {items.map((r) => (
            <tr key={r.id} className="border-t border-slate-100">
              <td className="px-3 py-2 font-mono">{r.key}</td>
              <td className="px-3 py-2">{r.isSystem ? t(`roleNames.${r.key}`) : (r.name[locale] ?? r.name.fr)}</td>
              <td className="px-3 py-2">{t(r.isSystem ? 'common.yes' : 'common.no')}</td>
              <td className="px-3 py-2">{t(r.requiresMfa ? 'common.yes' : 'common.no')}</td>
              <td className="px-3 py-2">{r.permissions.length}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
