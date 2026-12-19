'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { api, type LoginResponse, type SessionInfo } from '../../lib/api';
import { errorKey } from '../../lib/error-message';
import { useI18n } from '../../lib/i18n';
import { Button, ErrorBox, Field, LanguageSwitcher } from '../../lib/ui';

type Step =
  | { kind: 'credentials' }
  | { kind: 'tenant'; tenants: { slug: string; name: string }[] }
  | { kind: 'mfa'; challengeToken: string }
  | { kind: 'mfaSetup'; challengeToken: string; secret?: string }
  | { kind: 'recovery'; codes: string[] };

export default function LoginPage() {
  const { t, locale } = useI18n();
  const router = useRouter();
  const [step, setStep] = useState<Step>({ kind: 'credentials' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const done = () => router.push(`/${locale}/overview`);

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorKey(e));
    } finally {
      setBusy(false);
    }
  }

  async function handleLogin(res: LoginResponse) {
    setCode('');
    if (res.status === 'AUTHENTICATED') return done();
    if (res.status === 'TENANT_SELECTION_REQUIRED') return setStep({ kind: 'tenant', tenants: res.tenants });
    if (res.status === 'MFA_REQUIRED') return setStep({ kind: 'mfa', challengeToken: res.challengeToken });
    const setup = await api<{ secret: string }>('POST', '/auth/mfa/setup', { challengeToken: res.challengeToken });
    setStep({ kind: 'mfaSetup', challengeToken: res.challengeToken, secret: setup.secret });
  }

  const login = (tenantSlug?: string) => (e?: FormEvent) => {
    e?.preventDefault();
    void run(async () => handleLogin(await api<LoginResponse>('POST', '/auth/login', { email, password, tenantSlug })));
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'mfa') return;
    const body = useRecovery ? { challengeToken: step.challengeToken, recoveryCode: code } : { challengeToken: step.challengeToken, code };
    void run(async () => {
      await api<{ session: SessionInfo }>('POST', '/auth/mfa/verify', body);
      done();
    });
  };

  const activate = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'mfaSetup') return;
    void run(async () => {
      const res = await api<{ recoveryCodes: string[] }>('POST', '/auth/mfa/activate', { challengeToken: step.challengeToken, code });
      setStep({ kind: 'recovery', codes: res.recoveryCodes });
    });
  };

  return (
    <main className="mx-auto flex max-w-md flex-col gap-6 px-4 py-12">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">{t('app.name')}</h1>
        <LanguageSwitcher />
      </div>
      <ErrorBox messageKey={error} />

      {step.kind === 'credentials' && (
        <form onSubmit={login()} className="flex flex-col gap-4" aria-labelledby="login-title">
          <h2 id="login-title" className="text-xl font-semibold">{t('login.title')}</h2>
          <Field label={t('login.email')} type="email" autoComplete="username" value={email} onChange={setEmail} required />
          <Field label={t('login.password')} type="password" autoComplete="current-password" value={password} onChange={setPassword} required />
          <Button type="submit" disabled={busy}>{t('login.submit')}</Button>
        </form>
      )}

      {step.kind === 'tenant' && (
        <section className="flex flex-col gap-3" aria-labelledby="tenant-title">
          <h2 id="tenant-title" className="text-xl font-semibold">{t('login.selectTenant')}</h2>
          {step.tenants.map((tn) => (
            <Button key={tn.slug} onClick={() => login(tn.slug)()} disabled={busy}>{tn.name}</Button>
          ))}
        </section>
      )}

      {step.kind === 'mfa' && (
        <form onSubmit={verify} className="flex flex-col gap-4" aria-labelledby="mfa-title">
          <h2 id="mfa-title" className="text-xl font-semibold">{t('mfa.title')}</h2>
          {useRecovery ? (
            <Field label={t('mfa.recoveryCode')} value={code} onChange={setCode} autoComplete="off" required />
          ) : (
            <Field label={t('mfa.code')} value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required />
          )}
          <Button type="submit" disabled={busy}>{t('mfa.submit')}</Button>
          <button type="button" className="text-left text-sm text-blue-800 underline" onClick={() => { setUseRecovery(!useRecovery); setCode(''); }}>
            {t(useRecovery ? 'mfa.useCode' : 'mfa.useRecovery')}
          </button>
        </form>
      )}

      {step.kind === 'mfaSetup' && (
        <form onSubmit={activate} className="flex flex-col gap-4" aria-labelledby="setup-title">
          <h2 id="setup-title" className="text-xl font-semibold">{t('mfa.setupTitle')}</h2>
          <p>{t('mfa.setupHint')}</p>
          <div>
            <div className="text-sm font-medium">{t('mfa.secret')}</div>
            <code className="block break-all rounded bg-white p-3 font-mono text-lg" data-testid="mfa-secret">{step.secret}</code>
          </div>
          <Field label={t('mfa.code')} value={code} onChange={setCode} inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" required />
          <Button type="submit" disabled={busy}>{t('mfa.activate')}</Button>
        </form>
      )}

      {step.kind === 'recovery' && (
        <section className="flex flex-col gap-4" aria-labelledby="recovery-title">
          <h2 id="recovery-title" className="text-xl font-semibold">{t('mfa.recoveryTitle')}</h2>
          <p>{t('mfa.recoveryHint')}</p>
          <ul className="grid grid-cols-2 gap-2 font-mono" data-testid="recovery-codes">
            {step.codes.map((c) => <li key={c} className="rounded bg-white p-2">{c}</li>)}
          </ul>
          <Button onClick={done}>{t('mfa.continue')}</Button>
        </section>
      )}
    </main>
  );
}
