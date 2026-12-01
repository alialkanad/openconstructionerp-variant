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

interface SsoCfg {
  client_id: string;
  has_secret: boolean;
  enabled: boolean;
  allow_signup: boolean;
  default_role: 'viewer' | 'editor';
  active: boolean;
  redirect_uri: string;
}

function GoogleCard() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['vpay-ssocfg'], queryFn: () => apiGet<SsoCfg>('/v1/variant-payroll/admin/sso-config') });
  const [g, setG] = useState({ client_id: '', client_secret: '', enabled: true, allow_signup: true, default_role: 'viewer' });
  useEffect(() => {
    if (data) setG((x) => ({ ...x, client_id: data.client_id, enabled: data.enabled || !data.client_id, allow_signup: data.allow_signup, default_role: data.default_role }));
  }, [data]);
  const save = useMutation({
    mutationFn: () => apiPut<SsoCfg>('/v1/variant-payroll/admin/sso-config', { ...g, client_secret: g.client_secret || null }),
    onSuccess: (r) => {
      toast('success', r.active ? tr('تسجيل الدخول بـ Google مفعّل', 'Google sign-in is on') : tr('حُفظ (غير مفعّل)', 'Saved (off)'));
      setG((x) => ({ ...x, client_secret: '' }));
      qc.invalidateQueries({ queryKey: ['vpay-ssocfg'] });
    },
    onError: (e) => toast('error', tr('تعذّر الحفظ', 'Could not save'), getErrorMessage(e)),
  });
  const origin = window.location.origin;
  const redirect = `${origin}/auth/oidc/callback`;
  return (
    <div className={`${box} space-y-3`}>
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold">{tr('الدخول والتسجيل بحساب Google', 'Sign in and sign up with Google')}</div>
        <span className={`text-xs ${data?.active ? 'text-green-700' : 'text-content-tertiary'}`}>{data?.active ? tr('مفعّل', 'On') : tr('غير مفعّل', 'Off')}</span>
      </div>
      <details className="rounded-lg bg-surface-secondary p-3 text-sm">
        <summary className="cursor-pointer font-medium">{tr('كيف أحصل على Client ID و Client secret؟', 'How do I get the Client ID and secret?')}</summary>
        <ol className="mt-2 list-decimal space-y-1 ps-5">
          <li>{tr('افتح console.cloud.google.com وادخل بحساب Google الخاص بالشركة، وأنشئ مشروعاً جديداً (مثلاً Variant ERP).', 'Open console.cloud.google.com with the company Google account and create a project (e.g. Variant ERP).')}</li>
          <li>{tr('من «APIs & Services» ← «OAuth consent screen»: اختر External، اكتب اسم التطبيق وبريدك، واحفظ. ثم اضغط «Publish app».', 'APIs & Services → OAuth consent screen: choose External, enter the app name and your email, save, then "Publish app".')}</li>
          <li>{tr('من «Credentials» ← «Create credentials» ← «OAuth client ID»: النوع Web application.', 'Credentials → Create credentials → OAuth client ID: type Web application.')}</li>
          <li>
            {tr('في «Authorized redirect URIs» أضف هذا الرابط بالضبط:', 'Under "Authorized redirect URIs" add exactly:')}
            <div className="mt-1 flex gap-2">
              <code dir="ltr" className="flex-1 break-all rounded bg-surface-primary px-2 py-1 text-xs">{redirect}</code>
              <button type="button" className="text-xs text-oe-blue" onClick={() => navigator.clipboard?.writeText(redirect)}>{tr('نسخ', 'Copy')}</button>
            </div>
          </li>
          <li>{tr('اضغط Create، وانسخ Client ID و Client secret إلى الحقلين بالأسفل.', 'Press Create, then copy the Client ID and Client secret into the fields below.')}</li>
        </ol>
      </details>
      <label className="block text-sm">
        Client ID
        <input className={field} dir="ltr" autoCapitalize="none" value={g.client_id} onChange={(e) => setG({ ...g, client_id: e.target.value })} />
      </label>
      <label className="block text-sm">
        Client secret
        <input
          className={field}
          dir="ltr"
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          placeholder={data?.has_secret ? tr('محفوظ — اتركه فارغاً لعدم تغييره', 'Saved — leave empty to keep it') : ''}
          value={g.client_secret}
          onChange={(e) => setG({ ...g, client_secret: e.target.value })}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={g.enabled} onChange={(e) => setG({ ...g, enabled: e.target.checked })} />
        {tr('إظهار زر «الدخول بحساب Google» في صفحة الدخول', 'Show the "Continue with Google" button on the sign-in page')}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={g.allow_signup} onChange={(e) => setG({ ...g, allow_signup: e.target.checked })} />
        {tr('السماح لأي شخص جديد بإنشاء حساب بـ Google', 'Let new people create an account with Google')}
      </label>
      {g.allow_signup && (
        <label className="block text-sm">
          {tr('صلاحية الحساب الجديد', 'Role of a new account')}
          <select className={field} value={g.default_role} onChange={(e) => setG({ ...g, default_role: e.target.value })}>
            <option value="viewer">{tr('مشاهد (أنصح به، ثم ترفعها أنت)', 'Viewer (recommended; raise it yourself later)')}</option>
            <option value="editor">{tr('محرّر', 'Editor')}</option>
          </select>
        </label>
      )}
      <div className="text-xs text-content-tertiary">
        {tr('من لديه حساب بنفس بريد Gmail يدخل مباشرة بـ Google. وإن أُلغي خيار التسجيل، يدخل بـ Google فقط من أنشأت له حساباً.', 'Anyone whose account uses the same Gmail address can sign in with Google. With sign-up off, only people you created accounts for can use Google.')}
      </div>
      <Button disabled={!g.client_id || (!g.client_secret && !data?.has_secret) || save.isPending} onClick={() => save.mutate()}>
        {tr('حفظ', 'Save')}
      </Button>
    </div>
  );
}

function WelcomeCard({ on }: { on: boolean }) {
  const [email, setEmail] = useState('');
  const send = useMutation({
    mutationFn: () => apiPost<{ ok: boolean; reason: string }>('/v1/variant-payroll/admin/welcome', { email }),
    onSuccess: (r) =>
      r.ok ? toast('success', tr('أُرسلت رسالة الترحيب', 'Welcome email sent')) : toast('error', tr('لم تُرسل', 'Not sent'), r.reason),
    onError: (e) => toast('error', tr('لم تُرسل', 'Not sent'), getErrorMessage(e)),
  });
  return (
    <div className={`${box} space-y-2`}>
      <div className="font-semibold">{tr('رسالة الترحيب للمستخدمين الجدد', 'Welcome email for new users')}</div>
      <div className="text-sm text-content-tertiary">
        {tr(
          'كل مستخدم تنشئه من «إدارة المستخدمين» تصله تلقائياً رسالة فيها رابط النظام وزر «اختر كلمة المرور» (صالح 3 أيام). لإعادة الإرسال لمستخدم موجود اكتب بريده:',
          'Every user you create in User management automatically gets an email with the app address and a "Choose your password" button (valid 3 days). To send it again to an existing user, enter their email:',
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Input dir="ltr" type="email" placeholder="user@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
        <Button variant="secondary" disabled={!email.includes('@') || !on || send.isPending} onClick={() => send.mutate()}>
          {tr('إرسال', 'Send')}
        </Button>
      </div>
    </div>
  );
}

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
      <h1 className="text-2xl font-bold text-content-primary">{tr('إعدادات البريد والدخول', 'Email and sign-in settings')}</h1>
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
          <Button variant="secondary" disabled={!to.includes('@') || test.isPending || !on} onClick={() => test.mutate()}>
            {tr('إرسال', 'Send')}
          </Button>
        </div>
        {!on && <div className="text-xs text-content-tertiary">{tr('احفظ الإعدادات أولاً.', 'Save the settings first.')}</div>}
      </div>

      <WelcomeCard on={on} />
      <GoogleCard />
    </div>
  );
}
