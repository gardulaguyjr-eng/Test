'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '../../../../lib/api';
import { errorKey } from '../../../../lib/error-message';
import { useI18n } from '../../../../lib/i18n';
import { Button, ErrorBox, Table } from '../../../../lib/ui';

interface User {
  id: string;
  email: string;
  status: 'ACTIVE' | 'DISABLED';
  membershipActive: boolean;
  mfaEnabled: boolean;
  lockedUntil: string | null;
  roleAssignments: { roleKey: string }[];
}

export default function UsersPage() {
  const { t, dt } = useI18n();
  const [items, setItems] = useState<User[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: User[] }>('GET', '/users').then((r) => setItems(r.items)).catch((e: unknown) => setError(errorKey(e)));
  }, []);
  useEffect(load, [load]);

  async function unlock(id: string) {
    setError(null);
    try {
      await api('POST', `/users/${id}/unlock`);
      load();
    } catch (e) {
      setError(errorKey(e));
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold">{t('users.title')}</h1>
      <ErrorBox messageKey={error} />
      {items && (
        <Table head={[t('users.email'), t('users.status'), t('users.roles'), t('users.mfa'), t('users.locked'), '']} empty={items.length === 0}>
          {items.map((u) => (
            <tr key={u.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{u.email}</td>
              <td className="px-3 py-2">{t(u.status === 'ACTIVE' && u.membershipActive ? 'users.statusACTIVE' : 'users.statusDISABLED')}</td>
              <td className="px-3 py-2">{u.roleAssignments.map((r) => t(`roleNames.${r.roleKey}`)).join(', ')}</td>
              <td className="px-3 py-2">{t(u.mfaEnabled ? 'common.yes' : 'common.no')}</td>
              <td className="px-3 py-2">{u.lockedUntil ? dt(u.lockedUntil) : ''}</td>
              <td className="px-3 py-2">{u.lockedUntil && <Button variant="secondary" onClick={() => void unlock(u.id)}>{t('users.unlock')}</Button>}</td>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}
