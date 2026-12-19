'use client';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { UI_LOCALES } from '@boho/translations';
import { useI18n } from './i18n';

export function Button({ variant = 'primary', className = '', ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'danger' }) {
  const styles = {
    primary: 'bg-slate-900 text-white hover:bg-slate-700',
    secondary: 'bg-white text-slate-900 border border-slate-300 hover:bg-slate-100',
    danger: 'bg-red-700 text-white hover:bg-red-600',
  }[variant];
  return <button type="button" {...props} className={`min-h-11 rounded-md px-4 py-2 font-medium disabled:opacity-50 ${styles} ${className}`} />;
}

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  autoComplete?: string;
  inputMode?: 'numeric' | 'text';
  pattern?: string;
}) {
  const { label, onChange, ...rest } = props;
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <input {...rest} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-md border border-slate-300 bg-white px-3 py-2 text-base" />
    </label>
  );
}

export function ErrorBox({ messageKey }: { messageKey: string | null }) {
  const { t } = useI18n();
  if (!messageKey) return null;
  return <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-3 text-red-900">{t(messageKey)}</div>;
}

export function LanguageSwitcher() {
  const { t, locale } = useI18n();
  const pathname = usePathname();
  const router = useRouter();
  return (
    <label className="flex items-center gap-2 text-sm">
      <span>{t('common.language')}</span>
      <select
        value={locale}
        className="min-h-11 rounded-md border border-slate-300 bg-white px-2"
        onChange={(e) => router.push(pathname.replace(/^\/[a-z]{2}/, `/${e.target.value}`))}
      >
        {UI_LOCALES.map((l) => <option key={l} value={l}>{t(`common.locales.${l}`)}</option>)}
      </select>
    </label>
  );
}

export function Table({ head, children, empty }: { head: string[]; children: ReactNode; empty: boolean }) {
  const { t } = useI18n();
  return (
    <div className="overflow-x-auto rounded-md border border-slate-200 bg-white">
      <table className="w-full text-left text-sm">
        <thead className="bg-slate-100">
          <tr>{head.map((h) => <th key={h} scope="col" className="px-3 py-2 font-semibold">{h}</th>)}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
      {empty && <p className="p-4 text-slate-600">{t('common.empty')}</p>}
    </div>
  );
}
