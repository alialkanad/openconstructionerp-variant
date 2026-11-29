// Variant payroll - piece-rate tasks (phase 4).
import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input } from '@/shared/ui';
import { getErrorMessage } from '@/shared/lib/api';
import { useToastStore } from '@/stores/useToastStore';
import {
  api,
  CLAIM_STATUS_LABEL,
  fmtMoney,
  isoDay,
  TASK_STATUS_LABEL,
  whatsappLink,
  type BoqItem,
  type Claim,
  type Task,
  type TaskInput,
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
const num = (v: string | number) => Number(v || 0);
const fmtQty = (v: string | number) => num(v).toLocaleString('en-US', { maximumFractionDigits: 3 });

const STATUS_VARIANT: Record<string, 'success' | 'warning' | 'error' | 'neutral' | 'blue'> = {
  open: 'neutral',
  in_progress: 'blue',
  completed: 'success',
  closed: 'neutral',
  cancelled: 'error',
  submitted: 'warning',
  approved: 'blue',
  rejected: 'error',
  paid: 'success',
};

const UNITS = ['مقطوعية', 'م²', 'م³', 'م.ط', 'طن', 'قطعة', 'بيت', 'يوم'];

/* ── new task form ───────────────────────────────────────────────────────── */

function NewTaskForm({ projectId, onDone }: { projectId: string; onDone: () => void }) {
  const { data: workers = [] } = useQuery({
    queryKey: ['vpay-workers', projectId, false],
    queryFn: () => api.workers(projectId, false),
  });
  const empty = {
    who: 'worker' as 'worker' | 'outside',
    worker_id: '',
    assignee_name: '',
    assignee_phone: '',
    title: '',
    description: '',
    unit: 'مقطوعية',
    quantity: '1',
    unit_rate: '',
    start_date: isoDay(new Date()),
    due_date: '',
    boq: null as BoqItem | null,
  };
  const [f, setF] = useState(empty);
  const [boqQ, setBoqQ] = useState('');
  const [boqOpen, setBoqOpen] = useState(false);
  const { data: boqItems = [] } = useQuery({
    queryKey: ['vpay-boq', projectId, boqQ],
    queryFn: () => api.boqItems(projectId, boqQ),
    enabled: boqOpen,
  });
  const total = num(f.quantity) * num(f.unit_rate);
  const create = useMutation({
    mutationFn: () => {
      const body: TaskInput = {
        title: f.title.trim(),
        description: f.description || null,
        worker_id: f.who === 'worker' ? f.worker_id || null : null,
        assignee_name: f.who === 'outside' ? f.assignee_name.trim() : null,
        assignee_phone: f.who === 'outside' ? f.assignee_phone || null : null,
        boq_position_id: f.boq?.id ?? null,
        boq_label: f.boq ? `${f.boq.ordinal} ${f.boq.description}`.trim().slice(0, 500) : null,
        unit: f.unit,
        quantity: f.quantity,
        unit_rate: f.unit_rate || '0',
        start_date: f.start_date || null,
        due_date: f.due_date || null,
      };
      return api.createTask(projectId, body);
    },
    onSuccess: (t) => {
      okToast(tr(`أُضيفت المهمة ${t.code}`, `Task ${t.code} added`));
      setF(empty);
      onDone();
    },
    onError: errToast,
  });
  const ok =
    f.title.trim() &&
    (f.who === 'worker' ? f.worker_id : f.assignee_name.trim()) &&
    num(f.quantity) > 0 &&
    num(f.unit_rate) >= 0;

  return (
    <div className={`${box} space-y-3`}>
      <div className="font-semibold">{tr("مهمة جديدة بالقطعة", "New piece-rate task")}</div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-1">
          <input type="radio" checked={f.who === 'worker'} onChange={() => setF({ ...f, who: 'worker' })} />
          {tr("عامل من عمال المشروع", "A worker on this project")}
        </label>
        <label className="flex items-center gap-1">
          <input type="radio" checked={f.who === 'outside'} onChange={() => setF({ ...f, who: 'outside' })} />
          {tr("شخص من الخارج (لهذه المهمة فقط)", "Someone from outside (this task only)")}
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {f.who === 'worker' ? (
          <select className={field} value={f.worker_id} onChange={(e) => setF({ ...f, worker_id: e.target.value })}>
            <option value="">{tr("اختر العامل…", "Choose the worker…")}</option>
            {workers.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {w.trade ? ` - ${w.trade}` : ''}
              </option>
            ))}
          </select>
        ) : (
          <>
            <Input placeholder={tr("اسم المنفّذ", "Name of the person doing it")} value={f.assignee_name} onChange={(e) => setF({ ...f, assignee_name: e.target.value })} />
            <Input placeholder={tr("الهاتف (اختياري)", "Phone (optional)")} value={f.assignee_phone} onChange={(e) => setF({ ...f, assignee_phone: e.target.value })} />
          </>
        )}
        <Input
          placeholder={tr("وصف المهمة، مثلاً: نجارة سقف البيت 7", "Task, e.g. roof formwork for house 7")}
          value={f.title}
          onChange={(e) => setF({ ...f, title: e.target.value })}
        />
      </div>

      <div className="space-y-1">
        <div className="text-xs text-content-tertiary">{tr("ربط ببند من جدول الكميات (اختياري)", "Link to a bill-of-quantities item (optional)")}</div>
        {f.boq ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <Badge variant="blue">
              {f.boq.ordinal} {f.boq.description.slice(0, 80)}
            </Badge>
            <Button size="sm" variant="ghost" onClick={() => setF({ ...f, boq: null })}>
              {tr("إزالة", "Remove")}
            </Button>
          </div>
        ) : (
          <div className="relative">
            <Input
              placeholder={tr("ابحث في بنود جدول الكميات…", "Search bill-of-quantities items…")}
              value={boqQ}
              onFocus={() => setBoqOpen(true)}
              onChange={(e) => {
                setBoqQ(e.target.value);
                setBoqOpen(true);
              }}
            />
            {boqOpen && (
              <div className="absolute z-10 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border border-border-light bg-surface-primary shadow">
                {boqItems.length === 0 ? (
                  <div className="p-2 text-xs text-content-tertiary">{tr("لا توجد بنود مطابقة.", "No matching items.")}</div>
                ) : (
                  boqItems.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="block w-full border-b border-border-light p-2 text-start text-sm hover:bg-surface-secondary"
                      onClick={() => {
                        setF({ ...f, boq: b, unit: b.unit || f.unit, title: f.title || b.description.slice(0, 120) });
                        setBoqOpen(false);
                      }}
                    >
                      <span className="font-medium">{b.ordinal}</span> {b.description.slice(0, 120)}
                      <span className="text-xs text-content-tertiary">
                        {' '}
                        ({fmtQty(b.quantity)} {b.unit} - {b.boq_name})
                      </span>
                    </button>
                  ))
                )}
                <button type="button" className="block w-full p-2 text-xs text-content-tertiary" onClick={() => setBoqOpen(false)}>
                  {tr("إغلاق", "Close")}
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-2 sm:grid-cols-4">
        <label className="text-xs text-content-tertiary">
          {tr("الوحدة", "Unit")}
          <select className={`${field} mt-1 w-full`} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })}>
            {[...new Set([f.unit, ...UNITS])].map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs text-content-tertiary">
          {tr("الكمية", "Quantity")}
          <Input type="number" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} />
        </label>
        <label className="text-xs text-content-tertiary">
          {tr("سعر الوحدة", "Unit rate")}
          <Input type="number" value={f.unit_rate} onChange={(e) => setF({ ...f, unit_rate: e.target.value })} />
        </label>
        <div className="text-xs text-content-tertiary">
          {tr("قيمة المهمة", "Task value")}
          <div className="mt-2 text-base font-semibold text-content-primary">{fmtMoney(total)}</div>
        </div>
        <label className="text-xs text-content-tertiary">
          {tr("تاريخ البدء", "Start date")}
          <input type="date" className={`${field} mt-1 w-full`} value={f.start_date} onChange={(e) => setF({ ...f, start_date: e.target.value })} />
        </label>
        <label className="text-xs text-content-tertiary">
          {tr("الموعد المتوقع للإنجاز", "Expected finish")}
          <input type="date" className={`${field} mt-1 w-full`} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} />
        </label>
        <label className="text-xs text-content-tertiary sm:col-span-2">
          {tr("تفاصيل (اختياري)", "Details (optional)")}
          <Input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
        </label>
      </div>
      <Button variant="primary" disabled={!ok || create.isPending} onClick={() => create.mutate()}>
        {tr("إضافة المهمة", "Add task")}
      </Button>
    </div>
  );
}

/* ── printing ───────────────────────────────────────────────────────────── */

function printTask(t: Task, projectName: string) {
  const w = window.open('', '_blank');
  if (!w) {
    errToast(new Error(tr("اسمح للمتصفح بفتح النوافذ المنبثقة للطباعة", "Allow pop-up windows in the browser to print")));
    return;
  }
  const esc = (s: string | null | undefined) =>
    (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
  const rows = t.claims
    .filter((c) => c.status !== 'rejected')
    .map(
      (c) =>
        `<tr><td>${c.seq}</td><td>${c.claim_date}</td><td>${fmtQty(c.quantity)} ${esc(t.unit)}</td><td>${fmtMoney(c.amount)}</td><td>${esc(CLAIM_STATUS_LABEL[c.status])}</td><td>${fmtMoney(c.paid_amount)}</td><td>${esc(c.invoice_number)}</td></tr>`,
    )
    .join('');
  w.document.write(`<!doctype html><html dir="${isAr() ? 'rtl' : 'ltr'}" lang="${isAr() ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${esc(t.code)}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #999;padding:6px;text-align:start}th{background:#eee}.meta td{border:none;padding:2px 0}.sig{display:flex;justify-content:space-between;margin-top:48px}.sig div{width:30%;border-top:1px solid #333;padding-top:6px;text-align:center;font-size:13px}</style></head><body>
<h1>${tr("كشف حساب مهمة بالقطعة", "Piece-rate task statement")} ${esc(t.code)}</h1>
<table class="meta"><tr><td>${tr("المشروع:", "Project:")} ${esc(projectName)}</td><td>${tr("المنفّذ:", "Done by:")} ${esc(t.assignee_name)}${t.assignee_phone ? ' - ' + esc(t.assignee_phone) : ''}</td></tr>
<tr><td>${tr("المهمة:", "Task:")} ${esc(t.title)}</td><td>${t.boq_label ? tr('بند جدول الكميات: ', 'BOQ item: ') + esc(t.boq_label) : ''}</td></tr>
<tr><td>${tr("الكمية المتفق عليها:", "Agreed quantity:")} ${fmtQty(t.quantity)} ${esc(t.unit)} × ${fmtMoney(t.unit_rate)} = ${fmtMoney(t.total)}</td><td>${tr("الحالة:", "Status:")} ${esc(TASK_STATUS_LABEL[t.status])}</td></tr></table>
<table><tr><th>${tr("الدفعة", "Claim")}</th><th>${tr("التاريخ", "Date")}</th><th>${tr("الكمية المنجزة", "Quantity done")}</th><th>${tr("المبلغ", "Amount")}</th><th>${tr("الحالة", "Status")}</th><th>${tr("المصروف", "Paid")}</th><th>${tr("الفاتورة", "Invoice")}</th></tr>${rows}
<tr><th colspan="3">${tr("الإجمالي", "Total")}</th><th>${fmtMoney(t.approved_amount)}</th><th></th><th>${fmtMoney(t.paid_amount)}</th><th></th></tr></table>
<p>${tr("المنجز المعتمد:", "Approved work:")} ${fmtQty(t.done_qty)} ${tr("من", "of")} ${fmtQty(t.quantity)} ${esc(t.unit)} — ${tr("المتبقي للصرف:", "Left to pay:")} <b>${fmtMoney(t.unpaid_amount)}</b></p>
<div class="sig"><div>${tr("المشرف", "Foreman")}</div><div>${tr("المهندس", "Engineer")}</div><div>${tr("المستلم:", "Received by:")} ${esc(t.assignee_name)}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

function taskText(t: Task, projectName: string): string {
  const lines = [
    tr(`كشف مهمة ${t.code} - ${projectName}`, `Task statement ${t.code} - ${projectName}`),
    `${t.title}`,
    tr(`المنفّذ: ${t.assignee_name}`, `Done by: ${t.assignee_name}`),
    tr(`المتفق عليه: ${fmtQty(t.quantity)} ${t.unit} × ${fmtMoney(t.unit_rate)} = ${fmtMoney(t.total)}`, `Agreed: ${fmtQty(t.quantity)} ${t.unit} × ${fmtMoney(t.unit_rate)} = ${fmtMoney(t.total)}`),
    tr(`المنجز المعتمد: ${fmtQty(t.done_qty)} ${t.unit} = ${fmtMoney(t.approved_amount)}`, `Approved work: ${fmtQty(t.done_qty)} ${t.unit} = ${fmtMoney(t.approved_amount)}`),
    tr(`المصروف لك: ${fmtMoney(t.paid_amount)}`, `Paid to you: ${fmtMoney(t.paid_amount)}`),
    tr(`المتبقي لك: ${fmtMoney(t.unpaid_amount)}`, `Still due to you: ${fmtMoney(t.unpaid_amount)}`),
    'Variant Architecture Studio',
  ];
  return lines.join('\n');
}

/* ── one task ───────────────────────────────────────────────────────────── */

function ClaimRow({
  task,
  c,
  canApprove,
  canPay,
  run,
}: {
  task: Task;
  c: Claim;
  canApprove: boolean;
  canPay: boolean;
  run: (fn: () => Promise<unknown>, msg: string) => void;
}) {
  const pid = task.project_id;
  const left = num(c.amount) - num(c.paid_amount);
  const [payOpen, setPayOpen] = useState(false);
  const [pay, setPay] = useState({ date: isoDay(new Date()), amount: '' });
  return (
    <tr className="border-t border-border-light align-top">
      <td className="p-1">{c.seq}</td>
      <td className="p-1 whitespace-nowrap">{c.claim_date}</td>
      <td className="p-1 whitespace-nowrap">
        {fmtQty(c.quantity)} {task.unit}
      </td>
      <td className="p-1 font-semibold">{fmtMoney(c.amount)}</td>
      <td className="p-1">
        <Badge variant={STATUS_VARIANT[c.status]}>{CLAIM_STATUS_LABEL[c.status]}</Badge>
        {c.status === 'approved' && num(c.paid_amount) > 0 && (
          <div className="text-xs text-content-tertiary">{tr("صُرف", "Paid")} {fmtMoney(c.paid_amount)} {tr("- باقي", "- left")} {fmtMoney(left)}</div>
        )}
        {c.reject_reason && <div className="text-xs text-red-600">{tr("السبب:", "Reason:")} {c.reject_reason}</div>}
        {c.invoice_number && <div className="text-xs text-content-tertiary">{tr("فاتورة", "Invoice")} {c.invoice_number}</div>}
        {c.note && <div className="text-xs text-content-secondary">{c.note}</div>}
        <div className="text-xs text-content-tertiary">
          {c.submitted_by_name && tr(`سجّلها ${c.submitted_by_name}`, `Recorded by ${c.submitted_by_name}`)}
          {c.approved_by_name && c.status !== 'submitted' && tr(` - قرار ${c.approved_by_name}`, ` - decided by ${c.approved_by_name}`)}
        </div>
      </td>
      <td className="p-1">
        <div className="flex flex-wrap gap-1">
          {c.status === 'submitted' && canApprove && (
            <>
              <Button
                size="sm"
                variant="primary"
                onClick={() =>
                  window.confirm(tr(`اعتماد ${fmtQty(c.quantity)} ${task.unit} بمبلغ ${fmtMoney(c.amount)}؟ ستُنشأ فاتورة باسم ${task.assignee_name}.`, `Approve ${fmtQty(c.quantity)} ${task.unit} for ${fmtMoney(c.amount)}? An invoice will be created for ${task.assignee_name}.`)) &&
                  run(() => api.decideClaim(pid, task.id, c.id, { approve: true }), tr("اعتُمدت الدفعة وأُنشئت فاتورتها", "Claim approved and its invoice created"))
                }
              >
                {tr("اعتماد", "Approve")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const reason = window.prompt(tr("سبب الرفض؟", "Reason for rejecting?"));
                  if (reason !== null) run(() => api.decideClaim(pid, task.id, c.id, { approve: false, reason }), tr("رُفضت", "Rejected"));
                }}
              >
                {tr("رفض", "Reject")}
              </Button>
            </>
          )}
          {(c.status === 'submitted' || c.status === 'rejected') && (
            <Button size="sm" variant="ghost" onClick={() => run(() => api.deleteClaim(pid, task.id, c.id), tr("حُذفت", "Deleted"))}>
              {tr("حذف", "Delete")}
            </Button>
          )}
          {c.status === 'approved' && canPay && !payOpen && (
            <Button size="sm" variant="primary" onClick={() => setPayOpen(true)}>
              {tr("صرف", "Pay")}
            </Button>
          )}
        </div>
        {payOpen && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <input type="date" className={field} value={pay.date} max={isoDay(new Date())} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
            <Input
              type="number"
              className="w-28"
              placeholder={`${left}`}
              value={pay.amount}
              onChange={(e) => setPay({ ...pay, amount: e.target.value })}
            />
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                run(
                  () => api.payClaim(pid, task.id, c.id, { payment_date: pay.date, amount: pay.amount || null }),
                  tr(`سُجّل صرف ${fmtMoney(pay.amount || left)}`, `Payment of ${fmtMoney(pay.amount || left)} recorded`),
                );
                setPayOpen(false);
                setPay({ ...pay, amount: '' });
              }}
            >
              {tr("تأكيد الصرف", "Confirm payment")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPayOpen(false)}>
              {tr("إلغاء", "Cancel")}
            </Button>
            <div className="w-full text-xs text-content-tertiary">{tr("اترك المبلغ فارغاً لصرف الباقي كاملاً (", "Leave the amount empty to pay everything left (")}{fmtMoney(left)}).</div>
          </div>
        )}
      </td>
    </tr>
  );
}

function TaskCard({
  task,
  canApprove,
  canPay,
  open,
  onToggle,
  projectName,
}: {
  task: Task;
  canApprove: boolean;
  canPay: boolean;
  open: boolean;
  onToggle: () => void;
  projectName: string;
}) {
  const qc = useQueryClient();
  const pid = task.project_id;
  const busy = useMutation({
    mutationFn: async ({ fn }: { fn: () => Promise<unknown>; msg: string }) => fn(),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['vpay-tasks', pid] });
      okToast(v.msg);
    },
    onError: errToast,
  });
  const run = (fn: () => Promise<unknown>, msg: string) => busy.mutate({ fn, msg });
  const left = num(task.quantity) - num(task.done_qty) - num(task.pending_qty);
  const pct = Math.min(100, (num(task.done_qty) / Math.max(num(task.quantity), 0.0001)) * 100);
  const pendingPct = Math.min(100 - pct, (num(task.pending_qty) / Math.max(num(task.quantity), 0.0001)) * 100);
  const active = task.status === 'open' || task.status === 'in_progress';
  const [claim, setClaim] = useState({ date: isoDay(new Date()), qty: '', complete: false, note: '' });
  const overdue = active && task.due_date && task.due_date < isoDay(new Date());

  return (
    <div className={`${box} space-y-2`} id={`task-${task.id}`}>
      <button type="button" className="flex w-full flex-wrap items-start justify-between gap-2 text-start" onClick={onToggle}>
        <div>
          <div className="font-semibold">
            <span className="text-content-tertiary">{task.code}</span> {task.title}
          </div>
          <div className="text-xs text-content-secondary">
            {task.assignee_name}
            {task.worker_id ? '' : tr(" (من الخارج)", " (outside)")} - {fmtQty(task.quantity)} {task.unit} × {fmtMoney(task.unit_rate)} ={' '}
            <b>{fmtMoney(task.total)}</b>
          </div>
          {task.boq_label && <div className="text-xs text-content-tertiary">{tr("بند:", "Item:")} {task.boq_label.slice(0, 100)}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-1">
          {num(task.pending_qty) > 0 && <Badge variant="warning">{tr("بانتظار الاعتماد", "Waiting for approval")}</Badge>}
          {num(task.unpaid_amount) > 0 && <Badge variant="blue">{tr("للصرف", "To pay")} {fmtMoney(task.unpaid_amount)}</Badge>}
          {overdue && <Badge variant="error">{tr("متأخرة", "Late")}</Badge>}
          <Badge variant={STATUS_VARIANT[task.status]}>{TASK_STATUS_LABEL[task.status]}</Badge>
        </div>
      </button>
      <div className="h-2 w-full overflow-hidden rounded bg-surface-secondary">
        <div className="flex h-full">
          <div className="h-full bg-green-500" style={{ width: `${pct}%` }} />
          <div className="h-full bg-amber-400" style={{ width: `${pendingPct}%` }} />
        </div>
      </div>
      <div className="flex flex-wrap gap-x-4 text-xs text-content-secondary">
        <span>
          {tr("المنجز المعتمد:", "Approved work:")} {fmtQty(task.done_qty)} / {fmtQty(task.quantity)} {task.unit}
        </span>
        <span>{tr("المعتمد:", "Approved:")} {fmtMoney(task.approved_amount)}</span>
        <span>{tr("المصروف:", "Paid:")} {fmtMoney(task.paid_amount)}</span>
        {task.due_date && <span>{tr("الموعد:", "Due:")} {task.due_date}</span>}
      </div>

      {open && (
        <div className="space-y-3 border-t border-border-light pt-3">
          {task.description && <div className="text-sm">{task.description}</div>}
          {task.claims.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-content-tertiary">
                  <tr>
                    <th className="p-1 text-start">#</th>
                    <th className="p-1 text-start">{tr("التاريخ", "Date")}</th>
                    <th className="p-1 text-start">{tr("المنجز", "Done")}</th>
                    <th className="p-1 text-start">{tr("المبلغ", "Amount")}</th>
                    <th className="p-1 text-start">{tr("الحالة", "Status")}</th>
                    <th className="p-1"></th>
                  </tr>
                </thead>
                <tbody>
                  {task.claims.map((c) => (
                    <ClaimRow key={c.id} task={task} c={c} canApprove={canApprove} canPay={canPay} run={run} />
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {active && left > 0 && (
            <div className="space-y-2 rounded-lg bg-surface-secondary p-3">
              <div className="text-sm font-semibold">{tr("تسجيل إنجاز (المشرف)", "Report work done (foreman)")}</div>
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" className={field} value={claim.date} max={isoDay(new Date())} onChange={(e) => setClaim({ ...claim, date: e.target.value })} />
                <label className="flex items-center gap-1 text-sm">
                  <input type="checkbox" checked={claim.complete} onChange={(e) => setClaim({ ...claim, complete: e.target.checked })} />
                  {tr("أُنجزت بالكامل (", "Fully done (")}{fmtQty(left)} {task.unit})
                </label>
                {!claim.complete && (
                  <Input
                    type="number"
                    className="w-32"
                    placeholder={tr(`الكمية من ${fmtQty(left)}`, `Quantity of ${fmtQty(left)}`)}
                    value={claim.qty}
                    onChange={(e) => setClaim({ ...claim, qty: e.target.value })}
                  />
                )}
                <Input className="w-56" placeholder={tr("ملاحظة", "Note")} value={claim.note} onChange={(e) => setClaim({ ...claim, note: e.target.value })} />
                <Button
                  variant="primary"
                  size="sm"
                  disabled={!claim.complete && !(num(claim.qty) > 0)}
                  onClick={() => {
                    run(
                      () =>
                        api.addClaim(pid, task.id, {
                          claim_date: claim.date,
                          quantity: claim.complete ? null : claim.qty,
                          complete: claim.complete,
                          note: claim.note || null,
                        }),
                      tr("سُجّل الإنجاز وأُرسل للمهندس للاعتماد", "Work recorded and sent to the engineer for approval"),
                    );
                    setClaim({ ...claim, qty: '', complete: false, note: '' });
                  }}
                >
                  {tr("إرسال للاعتماد", "Send for approval")}
                </Button>
              </div>
              {!claim.complete && num(claim.qty) > 0 && (
                <div className="text-xs text-content-secondary">{tr("المبلغ:", "Amount:")} {fmtMoney(num(claim.qty) * num(task.unit_rate))}</div>
              )}
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => printTask(task, projectName)}>
              {tr("طباعة كشف المهمة", "Print task statement")}
            </Button>
            <a
              href={whatsappLink(task.assignee_phone, taskText(task, projectName))}
              target="_blank"
              rel="noreferrer"
              className="self-center text-sm text-green-700 underline"
            >
              {tr("إرسال الكشف على واتساب", "Send statement on WhatsApp")}
            </a>
            {canApprove && active && num(task.done_qty) > 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  window.confirm(tr("إغلاق المهمة على ما تم اعتماده؟ لن يُسجَّل عليها إنجاز بعد ذلك.", "Close the task at what was approved? No more work can be reported on it.")) &&
                  run(() => api.updateTask(pid, task.id, { status: 'closed' }), tr("أُغلقت المهمة", "Task closed"))
                }
              >
                {tr("إغلاق المهمة", "Close task")}
              </Button>
            )}
            {canApprove && task.status === 'closed' && (
              <Button size="sm" variant="ghost" onClick={() => run(() => api.updateTask(pid, task.id, { status: 'open' }), tr("أُعيد فتح المهمة", "Task reopened"))}>
                {tr("إعادة فتح", "Reopen")}
              </Button>
            )}
            {canApprove && num(task.done_qty) === 0 && task.status !== 'cancelled' && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  window.confirm(tr("إلغاء المهمة؟", "Cancel the task?")) && run(() => api.updateTask(pid, task.id, { status: 'cancelled' }), tr("أُلغيت المهمة", "Task cancelled"))
                }
              >
                {tr("إلغاء المهمة", "Cancel task")}
              </Button>
            )}
            {canApprove && num(task.done_qty) === 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => window.confirm(tr("حذف المهمة نهائياً؟", "Delete the task permanently?")) && run(() => api.deleteTask(pid, task.id), tr("حُذفت المهمة", "Task deleted"))}
              >
                {tr("حذف", "Delete")}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── the tab ────────────────────────────────────────────────────────────── */

export function TasksTab({
  projectId,
  projectName,
  focusTask,
}: {
  projectId: string;
  projectName: string;
  focusTask: string | null;
}) {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ['vpay-tasks', projectId], queryFn: () => api.tasks(projectId) });
  const [filter, setFilter] = useState<'active' | 'unpaid' | 'all'>('active');
  const [openId, setOpenId] = useState<string | null>(focusTask);
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    if (focusTask) {
      setOpenId(focusTask);
      setFilter('all');
      setTimeout(() => document.getElementById(`task-${focusTask}`)?.scrollIntoView({ behavior: 'smooth' }), 300);
    }
  }, [focusTask]);

  const tasks = useMemo(() => {
    const all = data?.tasks ?? [];
    if (filter === 'active')
      return all.filter((t) => t.status === 'open' || t.status === 'in_progress' || num(t.pending_qty) > 0 || num(t.unpaid_amount) > 0);
    if (filter === 'unpaid') return all.filter((t) => num(t.unpaid_amount) > 0 || num(t.pending_qty) > 0);
    return all;
  }, [data, filter]);

  if (!data) return <div className={box}>{tr("جارٍ التحميل…", "Loading…")}</div>;
  const t = data.totals;

  return (
    <div className="space-y-3">
      <div className={`${box} space-y-2`}>
        <div className="text-xs text-content-tertiary">
          {tr("مهام تُحسب لوحدها خارج الرواتب الشهرية: المشرف يسجّل الإنجاز، المهندس يعتمده فتُنشأ فاتورة في حسابات المشروع، ثم يُصرف المبلغ كاملاً أو على دفعات.", "Tasks paid on their own, outside monthly payroll: the foreman reports work done, the engineer approves it and an invoice is created in the project accounts, then it is paid in full or in parts.")}
        </div>
        <div className="grid gap-2 text-sm sm:grid-cols-4">
          <div>
            {tr("قيمة المهام", "Tasks value")}<div className="text-lg font-semibold">{fmtMoney(t.total ?? '0')}</div>
          </div>
          <div>
            {tr("المعتمد", "Approved")}<div className="text-lg font-semibold">{fmtMoney(t.approved_amount ?? '0')}</div>
          </div>
          <div>
            {tr("المصروف", "Paid")}<div className="text-lg font-semibold">{fmtMoney(t.paid_amount ?? '0')}</div>
          </div>
          <div>
            {tr("معتمد ولم يُصرف", "Approved, not paid")}<div className="text-lg font-semibold text-oe-blue">{fmtMoney(t.unpaid_amount ?? '0')}</div>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          {(
            [
              ['active', tr("الجارية", "Active")],
              ['unpaid', tr("بانتظار اعتماد أو صرف", "Waiting for approval or payment")],
              ['all', tr("الكل", "All")],
            ] as const
          ).map(([k, label]) => (
            <Button key={k} size="sm" variant={filter === k ? 'primary' : 'ghost'} onClick={() => setFilter(k)}>
              {label}
            </Button>
          ))}
        </div>
        {data.can_approve && (
          <Button variant={showNew ? 'ghost' : 'primary'} onClick={() => setShowNew(!showNew)}>
            {showNew ? tr("إخفاء النموذج", "Hide form") : tr("+ مهمة جديدة", "+ New task")}
          </Button>
        )}
      </div>

      {showNew && data.can_approve && (
        <NewTaskForm
          projectId={projectId}
          onDone={() => {
            qc.invalidateQueries({ queryKey: ['vpay-tasks', projectId] });
            setShowNew(false);
          }}
        />
      )}

      {tasks.length === 0 ? (
        <div className={box}>
          {tr("لا توجد مهام هنا.", "No tasks here.")}{data.can_approve ? tr(" أضف مهمة من زر \"مهمة جديدة\".", " Add one with the “New task” button.") : tr(" يضيف المهندس المهام، وتسجّل أنت إنجازها هنا.", " The engineer adds tasks; you report the work done here.")}
        </div>
      ) : (
        tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            canApprove={data.can_approve}
            canPay={data.can_pay}
            open={openId === task.id}
            onToggle={() => setOpenId(openId === task.id ? null : task.id)}
            projectName={projectName}
          />
        ))
      )}
    </div>
  );
}
