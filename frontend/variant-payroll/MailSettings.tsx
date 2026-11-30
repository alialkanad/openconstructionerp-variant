// Variant - outbound email settings (for password recovery and notifications), admin only.
import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Button, Input } from '@/shared/ui';
import { apiGet, apiPost, apiPut, getErrorMessage } from '@/shared/lib/api';
import { useAuthStore } from '@/stores/useAuthStore';
import { useToastStore } from '@/stores/useToastStore';
import { dirOf, tr } from './i18n';

const BASE = '/v1/variant-payroll/admin/mail-config';
const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const field = 'rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm w-full';

interface MailCfg {
  host: string;
  port: number;
  username: string;
  from_addr: string;
  frontend_url: string;
  enabled: boolean;
  has_password: boolean;
  active_backend: string;
  active_host: string;
  reset_link_base: string;
}

const toast = (type: 'success' | 'error', title: string, message?: string) =>
  useToastStore.getState().addToast({ type, title, message });

export default function MailSettings() {
  useTranslation();
  const role = useAuthStore((s) => s.userRole) ?? 'viewer';
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['vpay-mailcfg'],
    queryFn: () => apiGet<MailCfg>(BASE),
    enabled: role === 'admin',
  });
  const [f, setF] = useState({ host: 'smtp.hostinger.com', port: '587', username: '', from_addr: '', frontend_url: '', password: '' });
  const [to, setTo] = useState('');
  useEffect(() => {
    if (data && data.host) {
      setF({
        host: data.host,
        port: String(data.port || 587),
        username: data.username,
        from_addr: data.from_addr,
        frontend_url: data.frontend_url,
        password: '',
      });
    }
    if (data && !data.frontend_url) setF((x) => ({ ...x, frontend_url: x.frontend_url || window.location.origin }));
  }, [data]);

  const save = useMutation({
    mutationFn: () =>
      apiPut<MailCfg>(BASE, {
        host: f.host,
        port: Number(f.port || 587),
        username: f.username,
        from_addr: f.from_addr || f.username,
        frontend_url: f.frontend_url,
        password: f.password || null,
        enabled: true,
      }),
    onSuccess: () => {
      toast('success', tr('حُفظت إعدادات البريد', 'Email settings saved'));
      setF((x) => ({ ...x, password: '' }));
      qc.invalidateQueries({ queryKey: ['vpay-mailcfg'] });
    },
    onError: (e) => toast('error', tr('تعذّر الحفظ', 'Could not save'), getErrorMessage(e)),
  });
  const test = useMutation({
    mutationFn: () => apiPost<{ ok: boolean; backend: string; reason: string }>(`${BASE}/test`, { to }),
    onSuccess: (r) =>
      r.ok
        ? toast('success', tr('أُرسلت رسالة التجربة', 'Test email sent'), tr('افحص صندوق الوارد (والرسائل غير المرغوبة).', 'Check the inbox (and spam).'))
        : toast('error', tr('لم تُرسل الرسالة', 'The email was not sent'), r.reason),
    onError: (e) => toast('error', tr('لم تُرسل الرسالة', 'The email was not sent'), getErrorMessage(e)),
  });

  if (role !== 'admin') return <div className={box}>{tr('هذه الصفحة للمدير فقط.', 'This page is for admins only.')}</div>;
  if (isLoading) return <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>;
  if (error) return <div className={box}>{getErrorMessage(error)}</div>;

  const on = data?.active_backend === 'smtp' && !!data?.active_host;
  return (
    <div className="mx-auto max-w-2xl space-y-4" dir={dirOf()}>
      <h1 className="text-2xl font-bold text-content-primary">{tr('إعدادات البريد', 'Email settings')}</h1>
      <div className={`${box} text-sm ${on ? 'border-green-400' : 'border-amber-400'}`}>
        {on
          ? tr(`البريد يعمل الآن عبر ${data?.active_host}. رسائل «نسيت كلمة المرور» ستصل للمستخدمين.`, `Email is on through ${data?.active_host}. "Forgot password" emails will reach users.`)
          : tr('البريد غير مفعّل بعد: رسائل «نسيت كلمة المرور» لا تصل لأحد.', 'Email is not on yet: "Forgot password" emails reach no one.')}
      </div>

      <div className={`${box} space-y-3`}>
        <div className="text-sm text-content-tertiary">
          {tr(
            'أدخل بيانات صندوق البريد الذي سيُرسل منه النظام (مثلاً بريد الشركة على Hostinger). كلمة المرور تُحفظ مشفّرة ولا تظهر مرة أخرى.',
            'Enter the mailbox the system sends from (for example your company email on Hostinger). The password is stored encrypted and never shown again.',
          )}
        </div>
        <label className="block text-sm">
          {tr('خادم البريد (SMTP)', 'Mail server (SMTP)')}
          <input className={field} dir="ltr" value={f.host} onChange={(e) => setF({ ...f, host: e.target.value })} />
        </label>
        <label className="block text-sm">
          {tr('المنفذ', 'Port')}
          <input className={field} dir="ltr" inputMode="numeric" value={f.port} onChange={(e) => setF({ ...f, port: e.target.value })} />
        </label>
        <label className="block text-sm">
          {tr('البريد (اسم المستخدم)', 'Email address (username)')}
          <input
            className={field}
            dir="ltr"
            type="email"
            autoCapitalize="none"
            placeholder="info@variantarch.com"
            value={f.username}
            onChange={(e) => setF({ ...f, username: e.target.value, from_addr: f.from_addr && f.from_addr !== f.username ? f.from_addr : e.target.value })}
          />
        </label>
        <label className="block text-sm">
          {tr('كلمة مرور صندوق البريد', 'Mailbox password')}
          <input
            className={field}
            dir="ltr"
            type="password"
            autoComplete="new-password"
            autoCapitalize="none"
            placeholder={data?.has_password ? tr('محفوظة — اتركها فارغة لعدم تغييرها', 'Saved — leave empty to keep it') : ''}
            value={f.password}
            onChange={(e) => setF({ ...f, password: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          {tr('اسم المرسل والبريد الظاهر للمستلم', 'Sender shown to recipients')}
          <input
            className={field}
            dir="ltr"
            placeholder="Variant <info@variantarch.com>"
            value={f.from_addr}
            onChange={(e) => setF({ ...f, from_addr: e.target.value })}
          />
        </label>
        <label className="block text-sm">
          {tr('رابط النظام (تُبنى منه روابط الاستعادة)', 'App address (used in recovery links)')}
          <input className={field} dir="ltr" value={f.frontend_url} onChange={(e) => setF({ ...f, frontend_url: e.target.value })} />
        </label>
        <Button disabled={!f.host || !f.username || (!f.password && !data?.has_password) || save.isPending} onClick={() => save.mutate()}>
          {tr('حفظ وتفعيل', 'Save and turn on')}
        </Button>
      </div>

      <div className={`${box} space-y-2`}>
        <div className="font-semibold">{tr('إرسال رسالة تجربة', 'Send a test email')}</div>
        <div className="flex flex-wrap gap-2">
          <Input dir="ltr" type="email" placeholder="you@example.com" value={to} onChange={(e) => setTo(e.target.value)} />
          <Button variant="secondary" disabled={!to || test.isPending || !on} onClick={() => test.mutate()}>
            {tr('إرسال', 'Send')}
          </Button>
        </div>
        {!on && <div className="text-xs text-content-tertiary">{tr('احفظ الإعدادات أولاً.', 'Save the settings first.')}</div>}
      </div>
    </div>
  );
}
