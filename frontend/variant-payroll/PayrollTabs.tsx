import { Link } from 'react-router-dom';
// Variant monthly payroll - phase 2 tabs: advances & bonuses, and the payroll sheet.
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input } from '@/shared/ui';
import { getErrorMessage } from '@/shared/lib/api';
import { useToastStore } from '@/stores/useToastStore';
import {
  ADJ_KIND_LABEL,
  ADVANCE_KIND_LABEL,
  api,
  fmtMoney,
  isoDay,
  lineBalance,
  monthName,
  whatsappLink,
  PAYROLL_STATUS_LABEL,
  TYPE_LABEL,
  type PayLine,
  type Payroll,
} from './api';
import { isAr, tr } from './i18n';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const field = 'rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm';

function errToast(e: unknown) {
  useToastStore.getState().addToast({ type: 'error', title: tr("تعذّر الحفظ", "Could not save"), message: getErrorMessage(e) });
}
function okToast(title: string) {
  useToastStore.getState().addToast({ type: 'success', title });
}

function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  return (
    <label className="text-sm">
      {tr("الشهر", "Month")}
      <input
        type="month"
        value={month}
        onChange={(e) => e.target.value && onChange(e.target.value)}
        className="ms-2 rounded-lg border border-border-light px-2 py-1 text-sm"
      />
    </label>
  );
}

/* ── Advances & adjustments ─────────────────────────────────────────────── */

function LoansBox({ projectId, canManage }: { projectId: string; canManage: boolean }) {
  const qc = useQueryClient();
  const { data: loans = [] } = useQuery({ queryKey: ['vpay-loans', projectId], queryFn: () => api.loans(projectId) });
  const { data: workers = [] } = useQuery({
    queryKey: ['vpay-workers', projectId, false],
    queryFn: () => api.workers(projectId, false),
  });
  const today = isoDay(new Date());
  const nextMonth = (() => {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() + 1);
    return isoDay(d).slice(0, 7);
  })();
  const empty = { worker_id: '', loan_date: today, amount: '', installment: '', start_month: nextMonth, note: '' };
  const [f, setF] = useState(empty);
  const [open, setOpen] = useState(false);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['vpay-loans', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-payroll', projectId] });
  };
  const create = useMutation({
    mutationFn: () => api.createLoan(projectId, { ...f, note: f.note || null }),
    onSuccess: () => {
      refresh();
      setF(empty);
      setOpen(false);
      okToast(tr("سُجّل القرض، وسيُخصم القسط من الرواتب تلقائياً", "Loan recorded; the installment will be taken from salaries automatically"));
    },
    onError: errToast,
  });
  const del = useMutation({
    mutationFn: (id: string) => api.deleteLoan(projectId, id),
    onSuccess: () => {
      refresh();
      okToast(tr("حُذف القرض", "Loan deleted"));
    },
    onError: errToast,
  });
  const months = Number(f.installment) > 0 ? Math.ceil(Number(f.amount || 0) / Number(f.installment)) : 0;
  const active = loans.filter((l) => Number(l.remaining) > 0);
  const done = loans.filter((l) => Number(l.remaining) <= 0);

  return (
    <div className={`${box} space-y-2`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold">{tr("قروض بالأقساط", "Loans by installments")}</div>
        {canManage && (
          <Button size="sm" variant={open ? 'ghost' : 'primary'} onClick={() => setOpen(!open)}>
            {open ? tr("إخفاء", "Hide") : tr("+ قرض جديد", "+ New loan")}
          </Button>
        )}
      </div>
      <div className="text-xs text-content-tertiary">
        {tr("القرض مبلغ كبير يُخصم من راتب العامل قسطاً كل شهر. إذا لم يكفِ راتب الشهر يؤجَّل الباقي للشهر التالي. للعمال الشهريين فقط.", "A loan is a larger amount taken back from the salary in monthly installments. If a month’s pay is not enough, the rest waits for the next month. Monthly staff only.")}
      </div>
      {open && canManage && (
        <div className="grid gap-2 sm:grid-cols-3">
          <select className={field} value={f.worker_id} onChange={(e) => setF({ ...f, worker_id: e.target.value })}>
            <option value="">{tr("العامل…", "Worker…")}</option>
            {workers
              .filter((w) => w.worker_type !== 'daily')
              .map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
          </select>
          <label className="text-xs text-content-tertiary">
            {tr("تاريخ القرض", "Loan date")}
            <input type="date" className={`${field} mt-1 w-full`} value={f.loan_date} onChange={(e) => setF({ ...f, loan_date: e.target.value })} />
          </label>
          <label className="text-xs text-content-tertiary">
            {tr("أول قسط في شهر", "First installment in")}
            <input type="month" className={`${field} mt-1 w-full`} value={f.start_month} onChange={(e) => e.target.value && setF({ ...f, start_month: e.target.value })} />
          </label>
          <Input type="number" placeholder={tr("مبلغ القرض", "Loan amount")} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
          <Input type="number" placeholder={tr("القسط الشهري", "Monthly installment")} value={f.installment} onChange={(e) => setF({ ...f, installment: e.target.value })} />
          <Input placeholder={tr("ملاحظة", "Note")} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          {months > 0 && (
            <div className="text-xs text-content-secondary sm:col-span-3">
              {tr("يُسدَّد خلال", "Repaid over")} {months} {tr("شهر ابتداءً من", "months, starting")} {monthName(f.start_month)}.
            </div>
          )}
          <Button
            variant="primary"
            disabled={!f.worker_id || !(Number(f.amount) > 0) || !(Number(f.installment) > 0) || create.isPending}
            onClick={() => create.mutate()}
          >
            {tr("تسجيل القرض", "Record loan")}
          </Button>
        </div>
      )}
      {loans.length === 0 ? (
        <div className="text-sm text-content-secondary">{tr("لا توجد قروض.", "No loans.")}</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-content-tertiary">
              <tr>
                <th className="p-1 text-start">{tr("العامل", "Worker")}</th>
                <th className="p-1 text-start">{tr("القرض", "Loan")}</th>
                <th className="p-1 text-start">{tr("القسط", "Installment")}</th>
                <th className="p-1 text-start">{tr("سُدِّد", "Repaid")}</th>
                <th className="p-1 text-start">{tr("الباقي", "Left")}</th>
                <th className="p-1"></th>
              </tr>
            </thead>
            <tbody>
              {[...active, ...done].map((l) => {
                const pct = Math.min(100, (Number(l.repaid) / Math.max(Number(l.amount), 1)) * 100);
                return (
                  <tr key={l.id} className={`border-t border-border-light ${Number(l.remaining) <= 0 ? 'opacity-60' : ''}`}>
                    <td className="p-1">
                      <div className="font-medium">{l.worker_name}</div>
                      <div className="text-xs text-content-tertiary">
                        {l.loan_date} {tr("· من", "· from")} {monthName(l.start_month)}
                        {l.note ? ` · ${l.note}` : ''}
                      </div>
                      <div className="mt-1 h-1.5 w-full rounded bg-surface-secondary">
                        <div className="h-1.5 rounded bg-green-500" style={{ width: `${pct}%` }} />
                      </div>
                    </td>
                    <td className="p-1">{fmtMoney(l.amount)}</td>
                    <td className="p-1">{fmtMoney(l.installment)}</td>
                    <td className="p-1">{fmtMoney(l.repaid)}</td>
                    <td className="p-1 font-semibold">
                      {Number(l.remaining) > 0 ? (
                        <>
                          {fmtMoney(l.remaining)}
                          <div className="text-xs font-normal text-content-tertiary">{l.months_left} {tr("شهر", "months")}</div>
                        </>
                      ) : (
                        <Badge variant="success">{tr("سُدِّد", "Repaid")}</Badge>
                      )}
                    </td>
                    <td className="p-1">
                      {canManage && Number(l.repaid) === 0 && (
                        <Button size="sm" variant="ghost" onClick={() => window.confirm(tr("حذف القرض؟", "Delete the loan?")) && del.mutate(l.id)}>
                          {tr("حذف", "Delete")}
                        </Button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

export function AdvancesTab({ projectId, isManager }: { projectId: string; isManager: boolean }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(isoDay(new Date()).slice(0, 7));
  const { data: workers = [] } = useQuery({
    queryKey: ['vpay-workers', projectId, false],
    queryFn: () => api.workers(projectId, false),
  });
  const { data: advances = [] } = useQuery({
    queryKey: ['vpay-advances', projectId, month],
    queryFn: () => api.advances(projectId, month),
  });
  const { data: adjustments = [] } = useQuery({
    queryKey: ['vpay-adjustments', projectId, month],
    queryFn: () => api.adjustments(projectId, month),
  });
  const { data: payroll } = useQuery({
    queryKey: ['vpay-payroll', projectId, month],
    queryFn: () => api.payroll(projectId, month),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['vpay-advances', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-adjustments', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-payroll', projectId] });
  };

  const [adv, setAdv] = useState({ worker_id: '', advance_date: isoDay(new Date()), amount: '', kind: 'advance' as 'advance' | 'expense' | 'credit', note: '' });
  const addAdv = useMutation({
    mutationFn: () => api.addAdvance(projectId, { ...adv, note: adv.note || null }),
    onSuccess: (a) => {
      refresh();
      setAdv({ ...adv, amount: '', note: '' });
      if (a.apply_month) {
        setMonth(a.apply_month);
        okToast(tr(`رواتب شهر ${monthName(adv.advance_date.slice(0, 7))} مقفلة، فسُجّل المبلغ ويُخصم من راتب ${monthName(a.apply_month)}`, `Payroll for ${monthName(adv.advance_date.slice(0, 7))} is closed, so the amount was recorded and will be taken from ${monthName(a.apply_month)}`));
      } else okToast(tr("تم تسجيل المبلغ على حساب العامل", "Amount recorded on the worker’s account"));
    },
    onError: errToast,
  });
  const delAdv = useMutation({
    mutationFn: (id: string) => api.deleteAdvance(projectId, id),
    onSuccess: () => {
      refresh();
      okToast(tr("تم الحذف", "Deleted"));
    },
    onError: errToast,
  });

  const [adj, setAdj] = useState({ worker_id: '', kind: 'bonus' as 'bonus' | 'allowance' | 'deduction', amount: '', note: '' });
  const addAdj = useMutation({
    mutationFn: () => api.addAdjustment(projectId, { ...adj, month, note: adj.note || null }),
    onSuccess: () => {
      refresh();
      setAdj({ ...adj, amount: '', note: '' });
      okToast(tr("تم الحفظ", "Saved"));
    },
    onError: errToast,
  });
  const delAdj = useMutation({
    mutationFn: (id: string) => api.deleteAdjustment(projectId, id),
    onSuccess: () => {
      refresh();
      okToast(tr("تم الحذف", "Deleted"));
    },
    onError: errToast,
  });

  const workerSelect = (value: string, onChange: (v: string) => void) => (
    <select
      className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      <option value="">{tr("العامل…", "Worker…")}</option>
      {workers.map((w) => (
        <option key={w.id} value={w.id}>
          {w.name}
        </option>
      ))}
    </select>
  );

  const advTotal = advances.reduce((s, a) => s + (a.kind === 'credit' || a.kind === 'refund' ? -1 : 1) * Number(a.amount), 0);
  const balances = payroll?.lines ?? [];
  const selLine = balances.find((l) => l.worker_id === adv.worker_id);
  const monthClosed = !!payroll && payroll.status !== 'preview';
  const money = (n: number) => <span className={n < 0 ? 'text-red-600 font-semibold' : ''}>{fmtMoney(n)}</span>;

  return (
    <div className="space-y-3">
      <div className={box}>
        <MonthPicker month={month} onChange={setMonth} />
      </div>

      <div className={`${box} space-y-2`}>
        <div className="font-semibold">{tr("سلفة أو مصروف على حساب عامل", "Advance or expense on a worker’s account")}</div>
        <div className="text-xs text-content-tertiary">
          {tr("أي مبلغ يأخذه العامل (يومي أو أسبوعي) يُسجَّل هنا ويُخصم من راتبه عند إقفال الشهر. ما يُكتب في كشف الحضور اليومي يُخصم أيضاً. إذا كانت رواتب شهر التاريخ مقفلة يُخصم المبلغ تلقائياً من الشهر التالي. إذا زادت السلف عن الراتب يظهر الرصيد بالسالب ويُرحّل على العامل.", "Any money a worker takes (daily or weekly) is recorded here and taken from the salary when the month is closed. Amounts written on the daily sheet are taken too. If that month’s payroll is closed, the amount is taken from the next month. If advances exceed the salary, the balance shows negative and is carried on the worker.")}
        </div>
        {monthClosed && (
          <div className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">
            {tr("رواتب", "Payroll for")} {monthName(month)} {tr("مقفلة. أي سلفة بتاريخ في هذا الشهر ستُخصم من الشهر التالي.", "is closed. Any advance dated in this month will be taken from the next month.")}
          </div>
        )}
        <div className="grid gap-2 sm:grid-cols-5">
          {workerSelect(adv.worker_id, (v) => setAdv({ ...adv, worker_id: v }))}
          <input
            type="date"
            value={adv.advance_date}
            onChange={(e) => setAdv({ ...adv, advance_date: e.target.value })}
            className="rounded-lg border border-border-light px-2 py-2 text-sm"
          />
          <Input placeholder={tr("المبلغ", "Amount")} type="number" value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value })} />
          <select
            className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
            value={adv.kind}
            onChange={(e) => setAdv({ ...adv, kind: e.target.value as 'advance' | 'expense' | 'credit' })}
          >
            <option value="advance">{tr("سلفة", "Advance")}</option>
            <option value="expense">{tr("مصروف على حسابه", "Expense on his account")}</option>
            <option value="credit">{tr("دفعه عن الشركة (يُنقص ما عليه ويُسجَّل مصروف شركة)", "Paid for the company (reduces what he owes, booked as company expense)")}</option>
          </select>
          <Input placeholder={tr("ملاحظة", "Note")} value={adv.note} onChange={(e) => setAdv({ ...adv, note: e.target.value })} />
        </div>
        <Button
          variant="primary"
          disabled={!adv.worker_id || !(Number(adv.amount) > 0) || addAdv.isPending}
          onClick={() => addAdv.mutate()}
        >
          {tr("تسجيل", "Record")}
        </Button>
        {selLine && (
          <div className="text-xs text-content-secondary">
            {tr("رصيد", "Balance of")} {selLine.worker_name} {tr("في", "in")} {monthName(month)}{tr(": صافي الراتب", ": net pay")} {fmtMoney(selLine.net_pay)} {tr("− المأخوذ", "− taken")}{' '}
            {fmtMoney(Number(selLine.cash_paid) + Number(selLine.advances))} = {money(lineBalance(selLine))}
            {Number(adv.amount) > 0 && !monthClosed && (
              <> {tr("← بعد هذا المبلغ:", "→ after this amount:")} {money(lineBalance(selLine) - Number(adv.amount))}</>
            )}
          </div>
        )}
        {advances.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-content-tertiary">
                <tr>
                  <th className="p-1 text-start">{tr("التاريخ", "Date")}</th>
                  <th className="p-1 text-start">{tr("العامل", "Worker")}</th>
                  <th className="p-1 text-start">{tr("النوع", "Type")}</th>
                  <th className="p-1 text-start">{tr("المبلغ", "Amount")}</th>
                  <th className="p-1 text-start">{tr("ملاحظة", "Note")}</th>
                  <th className="p-1"></th>
                </tr>
              </thead>
              <tbody>
                {advances.map((a) => (
                  <tr key={a.id} className="border-t border-border-light">
                    <td className="p-1 whitespace-nowrap">
                      {a.advance_date}
                      {a.apply_month && a.apply_month !== a.advance_date.slice(0, 7) && (
                        <div className="text-xs text-amber-700">{tr("يُخصم من", "Taken from")} {monthName(a.apply_month)}</div>
                      )}
                    </td>
                    <td className="p-1">{a.worker_name}</td>
                    <td className="p-1">{ADVANCE_KIND_LABEL[a.kind] ?? a.kind}</td>
                    <td className={`p-1 ${a.kind === 'credit' || a.kind === 'refund' ? 'text-green-700' : ''}`}>{a.kind === 'credit' || a.kind === 'refund' ? '−' : ''}{fmtMoney(a.amount)}</td>
                    <td className="p-1">{a.note}</td>
                    <td className="p-1">
                      {a.payrun_id ? (
                        <Badge variant="success">{tr("خُصمت", "Deducted")}</Badge>
                      ) : a.kind !== 'carry' ? (
                        <Button size="sm" variant="ghost" onClick={() => delAdv.mutate(a.id)}>
                          {tr("حذف", "Delete")}
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border-light font-semibold">
                  <td className="p-1" colSpan={3}>
                    {tr("الإجمالي", "Total")}
                  </td>
                  <td className="p-1">{fmtMoney(advTotal)}</td>
                  <td colSpan={2}></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>

      {balances.length > 0 && (
        <div className={`${box} space-y-2`}>
          <div className="font-semibold">{tr("حساب العمال في", "Worker balances in")} {monthName(month)}</div>
          <div className="text-xs text-content-tertiary">
            {tr("صافي الراتب للشهر كاملاً ناقص ما أخذه العامل. الرقم بالسالب (أحمر) يعني أن العامل أخذ أكثر من راتبه، ويُرحّل الفرق عليه للشهر القادم.", "Net pay for the whole month minus what the worker took. A negative (red) figure means the worker took more than the salary; the difference is carried to next month.")}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-content-tertiary">
                <tr>
                  <th className="p-1 text-start">{tr("العامل", "Worker")}</th>
                  <th className="p-1 text-start">{tr("صافي الراتب", "Net pay")}</th>
                  <th className="p-1 text-start">{tr("سلف ومصاريف ومدفوعات", "Advances, expenses & payments")}</th>
                  <th className="p-1 text-start">{tr("الرصيد", "Balance")}</th>
                </tr>
              </thead>
              <tbody>
                {balances.map((l) => (
                  <tr key={l.worker_id} className="border-t border-border-light">
                    <td className="p-1">{l.worker_name}</td>
                    <td className="p-1">{fmtMoney(l.net_pay)}</td>
                    <td className="p-1">{fmtMoney(Number(l.cash_paid) + Number(l.advances))}</td>
                    <td className="p-1">{money(lineBalance(l))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <LoansBox projectId={projectId} canManage={!!payroll?.can_approve || isManager} />

      <div className={`${box} space-y-2`}>
        <div className="font-semibold">{tr("مكافآت وبدلات وخصومات الشهر", "Bonuses, allowances & deductions this month")}</div>
        {isManager ? (
          <>
            <div className="grid gap-2 sm:grid-cols-4">
              {workerSelect(adj.worker_id, (v) => setAdj({ ...adj, worker_id: v }))}
              <select
                className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
                value={adj.kind}
                onChange={(e) => setAdj({ ...adj, kind: e.target.value as 'bonus' | 'allowance' | 'deduction' })}
              >
                <option value="bonus">{tr("مكافأة / إضافي", "Bonus / extra")}</option>
                <option value="allowance">{tr("بدل", "Allowance")}</option>
                <option value="deduction">{tr("خصم", "Deduction")}</option>
              </select>
              <Input placeholder={tr("المبلغ", "Amount")} type="number" value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} />
              <Input placeholder={tr("السبب", "Reason")} value={adj.note} onChange={(e) => setAdj({ ...adj, note: e.target.value })} />
            </div>
            <Button
              variant="primary"
              disabled={!adj.worker_id || !(Number(adj.amount) > 0) || addAdj.isPending}
              onClick={() => addAdj.mutate()}
            >
              {tr("إضافة", "Add")}
            </Button>
          </>
        ) : (
          <div className="text-xs text-content-tertiary">{tr("المكافآت والخصومات يضيفها المهندس أو الإدارة.", "Bonuses and deductions are added by the engineer or management.")}</div>
        )}
        {adjustments.length > 0 && (
          <table className="w-full text-sm">
            <tbody>
              {adjustments.map((a) => (
                <tr key={a.id} className="border-t border-border-light">
                  <td className="p-1">{a.worker_name}</td>
                  <td className="p-1">{ADJ_KIND_LABEL[a.kind]}</td>
                  <td className={`p-1 ${a.kind === 'deduction' ? 'text-red-600' : 'text-green-700'}`}>
                    {a.kind === 'deduction' ? '−' : '+'}
                    {fmtMoney(a.amount)}
                  </td>
                  <td className="p-1">{a.note}</td>
                  <td className="p-1">
                    {isManager && (
                      <Button size="sm" variant="ghost" onClick={() => delAdj.mutate(a.id)}>
                        {tr("حذف", "Delete")}
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

/* ── Payroll sheet ──────────────────────────────────────────────────────── */

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function printHtml(title: string, body: string) {
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(`<!doctype html><html dir="${isAr() ? 'rtl' : 'ltr'}" lang="${isAr() ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#111}
h1{font-size:18px;margin:0 0 4px}h2{font-size:14px;margin:16px 0 6px}
.muted{color:#666;font-size:12px}
table{width:100%;border-collapse:collapse;font-size:12px;margin-top:8px}
th,td{border:1px solid #bbb;padding:5px 6px;text-align:start}
th{background:#f2f2f2}
.tot td{font-weight:bold;background:#fafafa}
.sig{display:flex;justify-content:space-between;margin-top:48px;font-size:12px}
.sig div{width:30%;border-top:1px solid #333;padding-top:6px;text-align:center}
.page{page-break-after:always}
@media print{button{display:none}}
</style></head><body>${body}<script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

function slipHtml(p: Payroll, l: PayLine): string {
  const row = (k: string, v: string, neg = false) =>
    `<tr><td>${esc(k)}</td><td>${neg ? '− ' : ''}${fmtMoney(v)}</td></tr>`;
  return `<div class="page">
<h1>Variant Architecture Studio — ${tr("قسيمة راتب", "Payslip")}</h1>
<div class="muted">${esc(p.project_name)} — ${tr("شهر", "Month")} ${esc(p.month)} — ${esc(PAYROLL_STATUS_LABEL[p.status] ?? p.status)}</div>
<h2>${esc(l.worker_name)} — ${esc(TYPE_LABEL[l.worker_type])}</h2>
<table>
<tr><th>${tr("البند", "Item")}</th><th>${tr("المبلغ", "Amount")} (${esc(p.currency_code)})</th></tr>
<tr><td>${tr("أيام الحضور / الغياب", "Days present / absent")}</td><td>${Number(l.days_present)} / ${l.days_absent}</td></tr>
${row(tr('المستحق عن الحضور', 'Earned for attendance'), l.earned)}
${Number(l.absence_deduction) ? `<tr><td class="muted">${tr("منه خصم الغياب", "of which absence deduction")}</td><td class="muted">${fmtMoney(l.absence_deduction)}</td></tr>` : ''}
${Number(l.bonus) ? row(tr('مكافأة / إضافي', 'Bonus / extra'), l.bonus) : ''}
${Number(l.allowance) ? row(tr('بدل', 'Allowance'), l.allowance) : ''}
${Number(l.deduction) ? row(tr('خصم', 'Deduction'), l.deduction, true) : ''}
${row(tr('الإجمالي', 'Gross'), l.gross)}
${Number(l.cnss_employee) ? row(tr('الضمان الاجتماعي (حصة العامل)', 'Social security (worker share)'), l.cnss_employee, true) : ''}
<tr class="tot"><td>${tr("صافي الراتب", "Net pay")}</td><td>${fmtMoney(l.net_pay)}</td></tr>
${Number(l.cash_paid) ? row(tr('مدفوع خلال الشهر (كشف الحضور)', 'Paid during the month (attendance sheet)'), l.cash_paid, true) : ''}
${Number(l.advances) ? row(tr('سلف ومصاريف', 'Advances & expenses'), l.advances, true) : ''}
${Number(l.loan_installment) ? row(tr('قسط قرض', 'Loan installment'), l.loan_installment, true) : ''}
<tr class="tot"><td>${Number(l.carry_over) ? tr('الرصيد (على العامل)', 'Balance (owed by worker)') : tr('المتبقي للصرف', 'Due to pay')}</td><td>${fmtMoney(lineBalance(l))}</td></tr>
${Number(l.carry_over) ? `<tr><td>${tr("يُرحّل كسلفة على الشهر القادم", "Carried as an advance to next month")}</td><td>${fmtMoney(l.carry_over)}</td></tr>` : ''}
</table>
<div class="sig"><div>${tr("توقيع العامل", "Worker signature")}</div><div>${tr("المشرف", "Foreman")}</div><div>${tr("المهندس", "Engineer")}</div></div>
</div>`;
}

function slipText(p: Payroll, l: PayLine): string {
  const L = (k: string, v: string | number) => `${k}: ${fmtMoney(v)}`;
  const parts = [
    tr(`قسيمة راتب ${monthName(p.month)} - ${p.project_name}`, `Payslip ${monthName(p.month)} - ${p.project_name}`),
    `${l.worker_name}`,
    tr(`الحضور ${Number(l.days_present)} يوم، الغياب ${l.days_absent}`, `Present ${Number(l.days_present)} days, absent ${l.days_absent}`),
    L(tr("المستحق", "Earned"), l.earned),
    Number(l.bonus) ? L(tr("مكافأة", "Bonus"), l.bonus) : '',
    Number(l.allowance) ? L(tr("بدل", "Allowance"), l.allowance) : '',
    Number(l.deduction) ? L(tr("خصم", "Deduction"), l.deduction) : '',
    Number(l.cnss_employee) ? L(tr("الضمان الاجتماعي", "Social security"), l.cnss_employee) : '',
    L(tr("صافي الراتب", "Net pay"), l.net_pay),
    Number(l.cash_paid) + Number(l.advances) ? L(tr("سلف ومدفوعات", "Advances & payments"), Number(l.cash_paid) + Number(l.advances)) : '',
    Number(l.loan_installment) ? L(tr("قسط قرض", "Loan installment"), l.loan_installment) : '',
    Number(l.carry_over) ? L(tr("الرصيد عليك (يُرحّل)", "You owe (carried over)"), lineBalance(l)) : L(tr("المتبقي لك", "Due to you"), l.due),
    'Variant Architecture Studio',
  ];
  return parts.filter(Boolean).join('\n');
}

function monthHtml(p: Payroll): string {
  const rows = p.lines
    .map(
      (l) => `<tr><td>${esc(l.worker_name)}</td><td>${esc(TYPE_LABEL[l.worker_type])}</td><td>${Number(l.days_present)}</td><td>${l.days_absent}</td>
<td>${fmtMoney(l.earned)}</td><td>${fmtMoney(Number(l.bonus) + Number(l.allowance) - Number(l.deduction))}</td><td>${fmtMoney(l.cnss_employee)}</td>
<td>${fmtMoney(l.net_pay)}</td><td>${fmtMoney(Number(l.cash_paid) + Number(l.advances) + Number(l.loan_installment || 0))}</td><td>${fmtMoney(l.due)}</td><td></td></tr>`,
    )
    .join('');
  const t = p.totals;
  return `<h1>Variant Architecture Studio — ${tr("كشف رواتب شهر", "Payroll for")} ${esc(p.month)}</h1>
<div class="muted">${esc(p.project_name)} — ${esc(PAYROLL_STATUS_LABEL[p.status] ?? p.status)}${p.approved_by_name ? tr(' — اعتمده: ', ' — approved by: ') + esc(p.approved_by_name) : ''}</div>
<table><tr><th>${tr("العامل", "Worker")}</th><th>${tr("النوع", "Type")}</th><th>${tr("حضور", "Present")}</th><th>${tr("غياب", "Absent")}</th><th>${tr("المستحق", "Earned")}</th><th>${tr("مكافآت/خصومات", "Bonus/deduction")}</th><th>CNSS</th><th>${tr("الصافي", "Net")}</th><th>${tr("مدفوع مسبقاً", "Already paid")}</th><th>${tr("المتبقي", "Due")}</th><th>${tr("التوقيع", "Signature")}</th></tr>
${rows}
<tr class="tot"><td colspan="4">${tr("الإجمالي", "Total")}</td><td>${fmtMoney(t.earned ?? '0')}</td><td>${fmtMoney(Number(t.bonus ?? 0) + Number(t.allowance ?? 0) - Number(t.deduction ?? 0))}</td><td>${fmtMoney(t.cnss_employee ?? '0')}</td><td>${fmtMoney(t.net_pay ?? '0')}</td><td>${fmtMoney(Number(t.cash_paid ?? 0) + Number(t.advances ?? 0) + Number(t.loan_installment ?? 0))}</td><td>${fmtMoney(t.due ?? '0')}</td><td></td></tr>
</table>
${Number(t.cnss_employer ?? 0) ? `<p class="muted">${tr("حصة الشركة في الضمان الاجتماعي:", "Company share of social security:")} ${fmtMoney(t.cnss_employer ?? '0')}</p>` : ''}
<div class="sig"><div>${tr("المشرف", "Foreman")}</div><div>${tr("المهندس", "Engineer")}</div><div>${tr("الإدارة", "Management")}</div></div>`;
}

export function PayrollTab({ projectId, isManager }: { projectId: string; isManager: boolean }) {
  const qc = useQueryClient();
  const [month, setMonth] = useState(isoDay(new Date()).slice(0, 7));
  const [payDate, setPayDate] = useState(isoDay(new Date()));
  const { data, isLoading } = useQuery({
    queryKey: ['vpay-payroll', projectId, month],
    queryFn: () => api.payroll(projectId, month),
  });
  const refresh = (p?: Payroll) => {
    if (p) qc.setQueryData(['vpay-payroll', projectId, month], p);
    qc.invalidateQueries({ queryKey: ['vpay-advances', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-month', projectId] });
  };
  const approve = useMutation({
    mutationFn: () => api.approvePayroll(projectId, month),
    onSuccess: (p) => {
      refresh(p);
      okToast(tr("تم اعتماد الشهر وإنشاء فواتير الرواتب", "Month approved and salary invoices created"));
    },
    onError: errToast,
  });
  const pay = useMutation({
    mutationFn: (ids: string[] | null) => api.payPayroll(projectId, month, { payment_date: payDate, worker_ids: ids }),
    onSuccess: (p) => {
      refresh(p);
      okToast(tr("تم تسجيل الصرف", "Payment recorded"));
    },
    onError: errToast,
  });
  const reopen = useMutation({
    mutationFn: () => api.reopenPayroll(projectId, month),
    onSuccess: (p) => {
      refresh(p);
      okToast(tr("تمت إعادة فتح الشهر وإلغاء فواتيره", "Month reopened and its invoices cancelled"));
    },
    onError: errToast,
  });

  const unpaid = useMemo(() => (data?.lines ?? []).filter((l) => !l.paid), [data]);
  const { data: allWorkers = [] } = useQuery({
    queryKey: ['vpay-workers', projectId, true],
    queryFn: () => api.workers(projectId, true),
  });
  const phoneOf = new Map(allWorkers.map((w) => [w.id, w.phone]));

  return (
    <div className="space-y-3">
      <div className={`${box} flex flex-wrap items-center gap-3`}>
        <MonthPicker month={month} onChange={setMonth} />
        {data && (
          <Badge variant={data.status === 'paid' ? 'success' : data.status === 'approved' ? 'warning' : 'neutral'}>
            {PAYROLL_STATUS_LABEL[data.status]}
          </Badge>
        )}
        {data && data.lines.length > 0 && (
          <Button size="sm" variant="secondary" onClick={() => printHtml(tr(`رواتب ${month}`, `Payroll ${month}`), monthHtml(data))}>
            {tr("طباعة كشف الشهر", "Print month sheet")}
          </Button>
        )}
        {data && data.lines.length > 0 && (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => printHtml(tr(`قسائم ${month}`, `Payslips ${month}`), data.lines.map((l) => slipHtml(data, l)).join(''))}
          >
            {tr("طباعة كل القسائم", "Print all payslips")}
          </Button>
        )}
      </div>

      {data && data.status === 'preview' && data.missing_sheets.length > 0 && (
        <details className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <summary className="cursor-pointer">
            {tr("تنبيه:", "Note:")} {data.missing_sheets.length} {tr("يوم بدون كشف حضور — لن يُخصم فيها شيء (اضغط للعرض)", "days without an attendance sheet — nothing is deducted for them (tap to see)")}
          </summary>
          <div className="mt-2">{data.missing_sheets.join(tr("، ", ", "))}</div>
        </details>
      )}

      {isLoading || !data ? (
        <div className={box}>{tr("جارٍ التحميل…", "Loading…")}</div>
      ) : data.lines.length === 0 ? (
        <div className={box}>{tr("لا يوجد عمال في هذا الشهر.", "No workers this month.")}</div>
      ) : (
        <div className={`${box} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="text-content-tertiary">
              <tr>
                <th className="p-2 text-start">{tr("العامل", "Worker")}</th>
                <th className="p-2 text-start">{tr("حضور/غياب", "Present/absent")}</th>
                <th className="p-2 text-start">{tr("المستحق", "Earned")}</th>
                <th className="p-2 text-start">{tr("مكافآت/خصم", "Bonus/deduction")}</th>
                <th className="p-2 text-start">CNSS</th>
                <th className="p-2 text-start">{tr("الصافي", "Net")}</th>
                <th className="p-2 text-start">{tr("مدفوع مسبقاً", "Already paid")}</th>
                <th className="p-2 text-start">{tr("المتبقي", "Due")}</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {data.lines.map((l) => {
                const adj = Number(l.bonus) + Number(l.allowance) - Number(l.deduction);
                return (
                  <tr key={l.worker_id} className="border-t border-border-light">
                    <td className="p-2">
                      <Link to={`/worker-profile?worker=${l.worker_id}`} className="font-medium text-oe-blue hover:underline">{l.worker_name}</Link>
                      <div className="text-xs text-content-tertiary">{TYPE_LABEL[l.worker_type]}</div>
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {Number(l.days_present)} / {l.days_absent}
                    </td>
                    <td className="p-2">{fmtMoney(l.earned)}</td>
                    <td className={`p-2 ${adj < 0 ? 'text-red-600' : adj > 0 ? 'text-green-700' : ''}`}>
                      {adj ? fmtMoney(adj) : '—'}
                    </td>
                    <td className="p-2">{Number(l.cnss_employee) ? fmtMoney(l.cnss_employee) : '—'}</td>
                    <td className="p-2 font-semibold">{fmtMoney(l.net_pay)}</td>
                    <td className="p-2">
                      {fmtMoney(Number(l.cash_paid) + Number(l.advances) + Number(l.loan_installment || 0))}
                      {Number(l.loan_installment) > 0 && (
                        <div className="text-xs text-content-tertiary">{tr("منها قسط قرض", "incl. loan installment")} {fmtMoney(l.loan_installment)}</div>
                      )}
                    </td>
                    <td className="p-2 font-semibold">
                      {Number(l.carry_over) > 0 ? (
                        <>
                          <span className="text-red-600">{fmtMoney(lineBalance(l))}</span>
                          <div className="text-xs text-red-600">{tr("عليه، يُرحّل للشهر القادم", "owed by worker, carried to next month")}</div>
                        </>
                      ) : (
                        fmtMoney(l.due)
                      )}
                    </td>
                    <td className="p-2 whitespace-nowrap">
                      {l.paid && data.status !== 'preview' ? (
                        <Badge variant="success">{tr("مصروف", "Paid")}</Badge>
                      ) : data.can_pay ? (
                        <Button size="sm" variant="ghost" disabled={pay.isPending} onClick={() => pay.mutate([l.worker_id])}>
                          {tr("صرف", "Pay")}
                        </Button>
                      ) : null}
                      <Button size="sm" variant="ghost" onClick={() => printHtml(tr(`قسيمة ${l.worker_name}`, `Payslip ${l.worker_name}`), slipHtml(data, l))}>
                        {tr("قسيمة", "Payslip")}
                      </Button>
                      <a
                        href={whatsappLink(phoneOf.get(l.worker_id), slipText(data, l))}
                        target="_blank"
                        rel="noreferrer"
                        className="ms-1 text-xs text-green-700 underline"
                        title={phoneOf.get(l.worker_id) ? tr("إرسال القسيمة للعامل على واتساب", "Send the payslip to the worker on WhatsApp") : tr("لا يوجد رقم للعامل: سيفتح واتساب لتختار المستلم", "No phone number for this worker: WhatsApp opens so you can pick the recipient")}
                      >
                        {tr("واتساب", "WhatsApp")}
                      </a>
                    </td>
                  </tr>
                );
              })}
              <tr className="border-t-2 border-border-light font-semibold">
                <td className="p-2" colSpan={2}>
                  {tr("الإجمالي", "Total")}
                </td>
                <td className="p-2">{fmtMoney(data.totals.earned)}</td>
                <td className="p-2">
                  {fmtMoney(Number(data.totals.bonus) + Number(data.totals.allowance) - Number(data.totals.deduction))}
                </td>
                <td className="p-2">{fmtMoney(data.totals.cnss_employee)}</td>
                <td className="p-2">{fmtMoney(data.totals.net_pay)}</td>
                <td className="p-2">
                  {fmtMoney(Number(data.totals.cash_paid) + Number(data.totals.advances) + Number(data.totals.loan_installment ?? 0))}
                </td>
                <td className="p-2">{fmtMoney(data.totals.due)}</td>
                <td></td>
              </tr>
            </tbody>
          </table>
          {Number(data.totals.cnss_employer) > 0 && (
            <div className="mt-2 text-xs text-content-tertiary">
              {tr("حصة الشركة في الضمان الاجتماعي:", "Company share of social security:")} {fmtMoney(data.totals.cnss_employer)} {tr("(النسب: العامل", "(rates: worker")} {Number(data.cnss_employee_rate)}{tr("% — الشركة", "% — company")}{' '}
              {Number(data.cnss_employer_rate)}%)
            </div>
          )}
        </div>
      )}

      {data && data.lines.length > 0 && (
        <div className={`${box} space-y-2`}>
          {data.status === 'preview' ? (
            data.can_approve ? (
              <>
                <div className="text-sm">
                  {tr("عند الاعتماد: تُنشأ فاتورة راتب لكل عامل في المشروع (تُخصم من الميزانية وتظهر في كشف حسابه)، وفاتورة للضمان الاجتماعي إن وُجد، ويُقفل حضور هذا الشهر.", "On approval: a salary invoice is created for each worker in the project (it counts against the budget and shows in their statement), plus a social-security invoice if any, and this month’s attendance is locked.")}
                </div>
                <Button
                  variant="primary"
                  disabled={approve.isPending}
                  onClick={() => {
                    const warn = data.missing_sheets.length
                      ? tr(`\nتنبيه: يوجد ${data.missing_sheets.length} يوم بدون كشف حضور.`, `\nNote: ${data.missing_sheets.length} days have no attendance sheet.`)
                      : '';
                    if (window.confirm(tr(`اعتماد رواتب شهر ${month} بصافي ${fmtMoney(data.totals.net_pay)}؟${warn}`, `Approve payroll for ${month} with net ${fmtMoney(data.totals.net_pay)}?${warn}`))) approve.mutate();
                  }}
                >
                  {tr("اعتماد الشهر وإنشاء الفواتير", "Approve month and create invoices")}
                </Button>
              </>
            ) : (
              <div className="text-sm text-content-secondary">{tr("بانتظار اعتماد المهندس.", "Waiting for the engineer’s approval.")}</div>
            )
          ) : (
            <>
              <div className="text-sm text-content-secondary">
                {tr("اعتمده", "Approved by")} {data.approved_by_name ?? ''} {data.approved_at ? tr(`في ${data.approved_at.slice(0, 10)}`, `on ${data.approved_at.slice(0, 10)}`) : ''}
              </div>
              {data.can_pay && unpaid.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-sm">
                    {tr("تاريخ الصرف", "Payment date")}
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="ms-2 rounded-lg border border-border-light px-2 py-1 text-sm"
                    />
                  </label>
                  <Button
                    variant="primary"
                    disabled={pay.isPending}
                    onClick={() => {
                      if (window.confirm(tr(`تسجيل صرف رواتب ${unpaid.length} عامل بمبلغ ${fmtMoney(unpaid.reduce((s, l) => s + Number(l.due), 0))}؟`, `Record salary payment for ${unpaid.length} workers, total ${fmtMoney(unpaid.reduce((s, l) => s + Number(l.due), 0))}?`)))
                        pay.mutate(null);
                    }}
                  >
                    {tr("صرف الكل", "Pay all")}
                  </Button>
                </div>
              )}
              {isManager && data.status === 'approved' && !data.lines.some((l) => l.paid && l.invoice_id) && (
                <Button
                  variant="ghost"
                  disabled={reopen.isPending}
                  onClick={() => {
                    if (window.confirm(tr("إعادة فتح الشهر ستلغي فواتير الرواتب التي أُنشئت. متابعة؟", "Reopening the month cancels the salary invoices that were created. Continue?"))) reopen.mutate();
                  }}
                >
                  {tr("إعادة فتح الشهر", "Reopen month")}
                </Button>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
