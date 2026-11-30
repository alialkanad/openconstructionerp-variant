// Variant payroll - one worker's profile: salary, advances, floats, loans, tasks, attendance.
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge, Button } from '@/shared/ui';
import {
  ADJ_KIND_LABEL,
  ADVANCE_KIND_LABEL,
  api,
  CUSTODY_ITEM_LABEL,
  fmtMoney,
  monthName,
  PAYROLL_STATUS_LABEL,
  STATUS_LABEL,
  TASK_STATUS_LABEL,
  TYPE_LABEL,
  whatsappLink,
  type WorkerProfile as Profile,
} from './api';
import { dirOf, isAr, tr } from './i18n';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const num = (v: string | number | null | undefined) => Number(v || 0);
const NEG_ADV = new Set(['credit', 'refund']);
const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

type Section = 'salary' | 'advances' | 'custody' | 'loans' | 'tasks' | 'attendance' | 'projects';

function statementText(p: Profile): string {
  const w = p.worker;
  const lines = [
    `${tr('كشف حساب', 'Account statement')}: ${w.name}`,
    `${tr('المشروع:', 'Project:')} ${p.project_name}`,
    '',
    ...p.months.map((m) => {
      const l = m.line;
      return `${monthName(m.month)}: ${tr('الصافي', 'net')} ${fmtMoney(l.net_pay)} - ${tr('مأخوذ', 'taken')} ${fmtMoney(num(l.advances) + num(l.cash_paid))}${num(l.loan_installment) ? ` - ${tr('قسط', 'installment')} ${fmtMoney(l.loan_installment)}` : ''} = ${fmtMoney(l.due)}${l.paid ? ` (${tr('مصروف', 'paid')})` : ''}`;
    }),
    '',
    `${tr('المتبقي له:', 'Still owed to him:')} ${fmtMoney(p.summary.owed)}`,
  ];
  if (num(p.summary.float_held)) lines.push(`${tr('عهدة معه:', 'Float he holds:')} ${fmtMoney(p.summary.float_held)}`);
  if (num(p.summary.loans_left)) lines.push(`${tr('باقي القروض:', 'Loans left:')} ${fmtMoney(p.summary.loans_left)}`);
  return lines.join('\n');
}

function printStatement(p: Profile) {
  const win = window.open('', '_blank');
  if (!win) return;
  const w = p.worker;
  const months = p.months
    .map((m) => {
      const l = m.line;
      return `<tr><td>${esc(monthName(m.month))}</td><td>${esc(m.project_name)}</td><td>${fmtMoney(l.earned)}</td><td>${fmtMoney(num(l.bonus) + num(l.allowance) - num(l.deduction))}</td><td>${fmtMoney(l.net_pay)}</td><td>${fmtMoney(num(l.advances) + num(l.cash_paid))}</td><td>${fmtMoney(l.loan_installment)}</td><td><b>${fmtMoney(l.due)}</b></td><td>${esc(l.paid ? tr('مصروف', 'Paid') + ' ' + (l.paid_date ?? '') : PAYROLL_STATUS_LABEL[m.status])}</td></tr>`;
    })
    .join('');
  const advs = p.advances
    .map(
      (a) =>
        `<tr><td>${a.advance_date}</td><td>${esc(ADVANCE_KIND_LABEL[a.kind] ?? a.kind)}</td><td>${esc(a.note)}</td><td>${NEG_ADV.has(a.kind) ? '−' : ''}${fmtMoney(a.amount)}</td></tr>`,
    )
    .join('');
  win.document.write(`<!doctype html><html dir="${isAr() ? 'rtl' : 'ltr'}" lang="${isAr() ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${esc(w.name)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#111}h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:18px 0 6px}table{width:100%;border-collapse:collapse;font-size:12px}td,th{border:1px solid #bbb;padding:5px;text-align:start}th{background:#f2f2f2}.muted{color:#555;font-size:12px}.sum{display:flex;gap:24px;margin-top:8px;font-size:13px}.sig{display:flex;justify-content:space-between;margin-top:48px;font-size:12px}.sig div{width:30%;border-top:1px solid #333;padding-top:6px;text-align:center}</style></head><body>
<h1>${tr('كشف حساب عامل', 'Worker account statement')}: ${esc(w.name)}</h1>
<div class="muted">${esc(TYPE_LABEL[w.worker_type])}${w.trade ? ' · ' + esc(w.trade) : ''} · ${tr('المشروع:', 'Project:')} ${esc(p.project_name)} · ${tr('من', 'since')} ${w.start_date ?? ''}</div>
<div class="sum"><div>${tr('مجموع المستحق:', 'Total earned:')} <b>${fmtMoney(p.summary.earned_total)}</b></div><div>${tr('المتبقي له:', 'Still owed:')} <b>${fmtMoney(p.summary.owed)}</b></div>${num(p.summary.float_held) ? `<div>${tr('عهدة معه:', 'Float held:')} <b>${fmtMoney(p.summary.float_held)}</b></div>` : ''}${num(p.summary.loans_left) ? `<div>${tr('باقي القروض:', 'Loans left:')} <b>${fmtMoney(p.summary.loans_left)}</b></div>` : ''}</div>
<h2>${tr('الرواتب شهراً بشهر', 'Salary month by month')}</h2>
<table><tr><th>${tr('الشهر', 'Month')}</th><th>${tr('المشروع', 'Project')}</th><th>${tr('المستحق', 'Earned')}</th><th>${tr('مكافآت/خصم', 'Bonus/deduction')}</th><th>${tr('الصافي', 'Net')}</th><th>${tr('سلف ومدفوع', 'Advances & cash')}</th><th>${tr('قسط', 'Installment')}</th><th>${tr('المتبقي', 'Left')}</th><th>${tr('الحالة', 'Status')}</th></tr>${months}</table>
<h2>${tr('السلف والمبالغ', 'Advances and amounts')}</h2>
<table><tr><th>${tr('التاريخ', 'Date')}</th><th>${tr('النوع', 'Type')}</th><th>${tr('التفاصيل', 'Details')}</th><th>${tr('المبلغ', 'Amount')}</th></tr>${advs}</table>
<div class="sig"><div>${tr('العامل:', 'Worker:')} ${esc(w.name)}</div><div>${tr('المحاسب', 'Accountant')}</div><div>${tr('المهندس', 'Engineer')}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  win.document.close();
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: 'red' | 'green' }) {
  return (
    <div className="rounded-lg bg-surface-secondary p-3">
      <div className="text-xs text-content-tertiary">{label}</div>
      <div className={`text-lg font-semibold ${tone === 'red' ? 'text-red-600' : tone === 'green' ? 'text-green-700' : ''}`}>{value}</div>
    </div>
  );
}

export default function WorkerProfile() {
  useTranslation();
  const [params, setParams] = useSearchParams();
  const wid = params.get('worker') ?? '';
  const section = (params.get('s') as Section) || 'salary';
  const setSection = (s: Section) => {
    const next = new URLSearchParams(params);
    next.set('s', s);
    setParams(next, { replace: true });
  };
  const { data: p, isLoading, error } = useQuery({
    queryKey: ['vpay-profile', wid],
    queryFn: () => api.workerProfile(wid),
    enabled: !!wid,
  });
  const [openMonth, setOpenMonth] = useState<string | null>(null);

  if (!wid) return <div className={box}>{tr('اختر عاملاً من قائمة العمال.', 'Choose a worker from the workers list.')}</div>;
  if (isLoading) return <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>;
  if (error || !p) return <div className={box}>{tr('تعذّر تحميل ملف العامل.', 'Could not load the worker profile.')}</div>;

  const w = p.worker;
  const pid = w.project_id ?? '';
  const payrollLink = (tab: string, extra = '') => `/monthly-payroll?project=${pid}&tab=${tab}${extra}`;
  const sections: { id: Section; label: string; count?: number }[] = [
    { id: 'salary', label: tr('الرواتب', 'Salary') },
    { id: 'advances', label: tr('السلف والمكافآت', 'Advances & bonuses'), count: p.advances.length + p.adjustments.length },
    { id: 'custody', label: tr('العهد', 'Floats'), count: p.custody.length },
    { id: 'loans', label: tr('القروض والإجازات', 'Loans & leave'), count: p.loans.length },
    { id: 'tasks', label: tr('مهام بالقطعة', 'Piece-rate tasks'), count: p.tasks.length },
    { id: 'attendance', label: tr('الحضور', 'Attendance') },
    { id: 'projects', label: tr('المشاريع', 'Projects'), count: p.assignments.length },
  ];

  return (
    <div className="space-y-4" dir={dirOf()}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link to={payrollLink('workers')} className="text-sm text-oe-blue hover:underline">
            {isAr() ? '→' : '←'} {tr('العمال', 'Workers')} · {p.project_name}
          </Link>
          <h1 className="mt-1 text-2xl font-bold text-content-primary">{w.name}</h1>
          <div className="text-sm text-content-tertiary">
            {[TYPE_LABEL[w.worker_type], w.trade, w.phone].filter(Boolean).join(' · ')}
            {w.start_date ? ` · ${tr('من', 'since')} ${w.start_date}` : ''}
          </div>
          <div className="mt-1 text-sm">
            {w.worker_type === 'daily'
              ? `${tr('اليومية:', 'Day rate:')} ${fmtMoney(w.daily_rate)}`
              : `${tr('الراتب:', 'Salary:')} ${fmtMoney(w.monthly_salary)}`}
            {!w.active && <Badge variant="neutral">{tr('غير نشط', 'Inactive')}</Badge>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={() => printStatement(p)}>
            {tr('طباعة كشف الحساب', 'Print statement')}
          </Button>
          <a
            className="inline-flex items-center rounded-lg border border-green-600 px-3 py-1.5 text-sm text-green-700 hover:bg-green-50"
            href={whatsappLink(w.phone, statementText(p))}
            target="_blank"
            rel="noreferrer"
          >
            {tr('واتساب', 'WhatsApp')}
          </a>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label={tr('المتبقي له', 'Still owed to him')} value={fmtMoney(p.summary.owed)} tone={num(p.summary.owed) < 0 ? 'red' : undefined} />
        <Stat label={tr('عهدة معه', 'Float he holds')} value={fmtMoney(p.summary.float_held)} />
        <Stat label={tr('باقي القروض', 'Loans left')} value={fmtMoney(p.summary.loans_left)} />
        <Stat
          label={p.summary.leave_balance !== null ? tr('رصيد الإجازات (أيام)', 'Leave balance (days)') : tr('مهام مفتوحة', 'Open tasks')}
          value={p.summary.leave_balance !== null ? String(num(p.summary.leave_balance)) : String(p.summary.open_tasks)}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <Link className="rounded-full border border-border-light px-3 py-1 text-sm hover:bg-surface-secondary" to={payrollLink('advances')}>
          + {tr('سلفة أو مكافأة', 'Advance or bonus')}
        </Link>
        <Link className="rounded-full border border-border-light px-3 py-1 text-sm hover:bg-surface-secondary" to={payrollLink('custody', `&worker=${w.id}`)}>
          + {tr('عهدة', 'Float')}
        </Link>
        <Link className="rounded-full border border-border-light px-3 py-1 text-sm hover:bg-surface-secondary" to={payrollLink('payroll')}>
          {tr('كشف الرواتب', 'Payroll')}
        </Link>
      </div>

      <div className="v-seg-tabs flex gap-1 overflow-x-auto border-b border-border-light">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => setSection(s.id)}
            className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm ${section === s.id ? 'border-oe-blue text-oe-blue' : 'border-transparent text-content-secondary'}`}
          >
            {s.label}
            {s.count ? <span className="ms-1 text-xs text-content-tertiary">({s.count})</span> : null}
          </button>
        ))}
      </div>

      {section === 'salary' && (
        <div className={box}>
          {p.months.length === 0 ? (
            <div>{tr('لا توجد رواتب بعد.', 'No salary months yet.')}</div>
          ) : (
            <div className="space-y-2">
              {[...p.months].reverse().map((m) => {
                const l = m.line;
                const key = m.month + m.project_id;
                const taken = num(l.advances) + num(l.cash_paid);
                return (
                  <div key={key} className="rounded-lg border border-border-light">
                    <button type="button" className="flex w-full items-center justify-between gap-2 p-3 text-start" onClick={() => setOpenMonth(openMonth === key ? null : key)}>
                      <div>
                        <div className="font-semibold">{monthName(m.month)}</div>
                        <div className="text-xs text-content-tertiary">
                          {m.project_name} · {l.paid ? tr('مصروف', 'Paid') : PAYROLL_STATUS_LABEL[m.status]}
                        </div>
                      </div>
                      <div className="text-end">
                        <div className={`font-semibold ${l.paid ? 'text-green-700' : num(l.due) < 0 ? 'text-red-600' : ''}`}>{fmtMoney(l.due)}</div>
                        <div className="text-xs text-content-tertiary">{l.paid ? tr('صُرف له', 'paid to him') : tr('المتبقي له', 'still owed')}</div>
                      </div>
                    </button>
                    {openMonth === key && (
                      <table className="w-full border-t border-border-light text-sm">
                        <tbody>
                          <tr><td className="p-2">{tr('أيام الحضور', 'Days present')}</td><td className="p-2">{num(l.days_present)} {l.days_absent ? `· ${tr('غياب', 'absent')} ${l.days_absent}` : ''}</td></tr>
                          <tr><td className="p-2">{tr('المستحق', 'Earned')}</td><td className="p-2">{fmtMoney(l.earned)}</td></tr>
                          {num(l.bonus) + num(l.allowance) > 0 && <tr><td className="p-2">{tr('مكافآت وبدلات', 'Bonuses & allowances')}</td><td className="p-2 text-green-700">+{fmtMoney(num(l.bonus) + num(l.allowance))}</td></tr>}
                          {num(l.deduction) > 0 && <tr><td className="p-2">{tr('خصم', 'Deduction')}</td><td className="p-2 text-red-600">−{fmtMoney(l.deduction)}</td></tr>}
                          {num(l.cnss_employee) > 0 && <tr><td className="p-2">{tr('الضمان الاجتماعي', 'CNSS')}</td><td className="p-2">−{fmtMoney(l.cnss_employee)}</td></tr>}
                          <tr><td className="p-2 font-semibold">{tr('الصافي', 'Net')}</td><td className="p-2 font-semibold">{fmtMoney(l.net_pay)}</td></tr>
                          <tr><td className="p-2">{tr('سلف ومبالغ مأخوذة', 'Advances & cash taken')}</td><td className="p-2">−{fmtMoney(taken)}</td></tr>
                          {num(l.loan_installment) > 0 && <tr><td className="p-2">{tr('قسط قرض', 'Loan installment')}</td><td className="p-2">−{fmtMoney(l.loan_installment)}</td></tr>}
                          <tr className="bg-surface-secondary"><td className="p-2 font-semibold">{tr('المتبقي', 'Left to pay')}</td><td className="p-2 font-semibold">{fmtMoney(l.due)}{l.paid_date ? ` · ${tr('صُرف', 'paid')} ${l.paid_date}` : ''}</td></tr>
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
              <div className="flex justify-between rounded-lg bg-surface-secondary p-3 font-semibold">
                <span>{tr('المتبقي له في كل الأشهر غير المصروفة', 'Still owed across unpaid months')}</span>
                <span>{fmtMoney(p.summary.owed)}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'advances' && (
        <div className="space-y-3">
          <div className={box}>
            <div className="mb-2 font-semibold">{tr('السلف والمبالغ', 'Advances and amounts')}</div>
            {p.advances.length === 0 ? (
              <div className="text-sm">{tr('لا توجد سلف.', 'No advances.')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <tbody>
                    {p.advances.map((a) => (
                      <tr key={a.id} className="border-t border-border-light">
                        <td className="p-1 whitespace-nowrap">{a.advance_date}</td>
                        <td className="p-1">{ADVANCE_KIND_LABEL[a.kind] ?? a.kind}</td>
                        <td className="p-1 text-content-tertiary">{a.note}</td>
                        <td className={`p-1 whitespace-nowrap ${NEG_ADV.has(a.kind) ? 'text-green-700' : ''}`}>
                          {NEG_ADV.has(a.kind) ? '−' : ''}
                          {fmtMoney(a.amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <div className={box}>
            <div className="mb-2 font-semibold">{tr('المكافآت والخصومات', 'Bonuses and deductions')}</div>
            {p.adjustments.length === 0 ? (
              <div className="text-sm">{tr('لا توجد.', 'None.')}</div>
            ) : (
              <table className="w-full text-sm">
                <tbody>
                  {p.adjustments.map((a) => (
                    <tr key={a.id} className="border-t border-border-light">
                      <td className="p-1">{monthName(a.month)}</td>
                      <td className="p-1">{ADJ_KIND_LABEL[a.kind]}</td>
                      <td className="p-1 text-content-tertiary">{a.note}</td>
                      <td className={`p-1 ${a.kind === 'deduction' ? 'text-red-600' : 'text-green-700'}`}>
                        {a.kind === 'deduction' ? '−' : '+'}
                        {fmtMoney(a.amount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {section === 'custody' && (
        <div className="space-y-2">
          {p.custody.length === 0 ? (
            <div className={box}>{tr('لا توجد عهد عليه.', 'He holds no floats.')}</div>
          ) : (
            p.custody.map((c) => (
              <div key={c.id} className={box}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold">
                      {tr('عهدة', 'Float')} {c.seq} · {fmtMoney(c.amount)}
                    </div>
                    <div className="text-xs text-content-tertiary">
                      {c.issue_date}
                      {c.purpose ? ` · ${c.purpose}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant={c.status === 'open' ? 'blue' : 'neutral'}>{c.status === 'open' ? tr('مفتوحة', 'Open') : tr('مقفلة', 'Closed')}</Badge>
                    <span className="font-semibold">
                      {tr('المتبقي:', 'Left:')} {fmtMoney(c.balance)}
                    </span>
                  </div>
                </div>
                {c.items.length > 0 && (
                  <ul className="mt-2 space-y-1 text-sm">
                    {c.items.map((i) => (
                      <li key={i.id} className="flex justify-between gap-2 border-t border-border-light pt-1">
                        <span>
                          {i.item_date} · {CUSTODY_ITEM_LABEL[i.kind] ?? i.kind}
                          {i.worker_name ? ` · ${i.worker_name}` : ''}
                          {i.note && i.note !== i.worker_name ? ` · ${i.note}` : ''}
                        </span>
                        <span>{fmtMoney(i.amount)}</span>
                      </li>
                    ))}
                  </ul>
                )}
                <Link className="mt-2 inline-block text-sm text-oe-blue hover:underline" to={payrollLink('custody', `&worker=${w.id}`)}>
                  {tr('فتح في صفحة العهد', 'Open in floats')}
                </Link>
              </div>
            ))
          )}
        </div>
      )}

      {section === 'loans' && (
        <div className="space-y-3">
          <div className={box}>
            <div className="mb-2 font-semibold">{tr('القروض', 'Loans')}</div>
            {p.loans.length === 0 ? (
              <div className="text-sm">{tr('لا توجد قروض.', 'No loans.')}</div>
            ) : (
              p.loans.map((l) => (
                <div key={l.id} className="border-t border-border-light py-2 text-sm">
                  {l.loan_date} · {fmtMoney(l.amount)} · {tr('القسط', 'installment')} {fmtMoney(l.installment)} · {tr('سُدد', 'repaid')} {fmtMoney(l.repaid)} ·{' '}
                  <b>
                    {tr('الباقي', 'left')} {fmtMoney(l.remaining)}
                  </b>
                  {l.note ? <span className="text-content-tertiary"> · {l.note}</span> : null}
                </div>
              ))
            )}
          </div>
          {p.leave && (
            <div className={box}>
              <div className="mb-2 font-semibold">{tr('الإجازات', 'Leave')}</div>
              <div className="text-sm">
                {tr('المكتسب:', 'Earned:')} {num(p.leave.earned)} · {tr('رصيد سابق:', 'Opening:')} {num(p.leave.opening)} · {tr('المأخوذ:', 'Taken:')} {num(p.leave.taken)} ·{' '}
                <b>
                  {tr('الرصيد:', 'Balance:')} {num(p.leave.balance)} {tr('يوم', 'days')}
                </b>
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'tasks' && (
        <div className={box}>
          {p.tasks.length === 0 ? (
            <div className="text-sm">{tr('لا توجد مهام بالقطعة.', 'No piece-rate tasks.')}</div>
          ) : (
            p.tasks.map((t) => (
              <Link
                key={t.id}
                to={`/monthly-payroll?project=${t.project_id}&tab=tasks&task=${t.id}`}
                className="flex justify-between gap-2 border-t border-border-light py-2 text-sm hover:bg-surface-secondary"
              >
                <span>
                  {t.code} · {t.title} · {TASK_STATUS_LABEL[t.status]}
                </span>
                <span>
                  {fmtMoney(t.approved_amount)} / {fmtMoney(t.total)}
                </span>
              </Link>
            ))
          )}
        </div>
      )}

      {section === 'attendance' && (
        <div className={box}>
          <div className="mb-2 text-xs text-content-tertiary">{tr('آخر شهرين', 'Last two months')}</div>
          {p.attendance.length === 0 ? (
            <div className="text-sm">{tr('لا يوجد حضور مسجّل.', 'No attendance recorded.')}</div>
          ) : (
            <table className="w-full text-sm">
              <tbody>
                {p.attendance.map((a) => (
                  <tr key={a.date + a.project_name} className="border-t border-border-light">
                    <td className="p-1 whitespace-nowrap">{a.date}</td>
                    <td className={`p-1 ${a.status === 'absent' ? 'text-red-600' : ''}`}>{STATUS_LABEL[a.status] ?? a.status}</td>
                    <td className="p-1">{num(a.paid_amount) ? fmtMoney(a.paid_amount) : ''}</td>
                    <td className="p-1 text-content-tertiary">{a.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {section === 'projects' && (
        <div className={box}>
          {p.assignments.map((a) => (
            <div key={a.id} className="border-t border-border-light py-2 text-sm">
              <b>{a.project_name}</b> · {a.from_date} {isAr() ? '←' : '→'} {a.to_date ?? tr('حتى الآن', 'now')}
              {a.note ? <span className="text-content-tertiary"> · {a.note}</span> : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
