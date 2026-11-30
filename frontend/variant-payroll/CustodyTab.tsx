// Variant payroll - floats (عهد): company money held by a person until he accounts for it.
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input } from '@/shared/ui';
import { getErrorMessage } from '@/shared/lib/api';
import { useToastStore } from '@/stores/useToastStore';
import {
  api,
  CUSTODY_CATEGORIES,
  CUSTODY_ITEM_LABEL,
  fmtMoney,
  isoDay,
  whatsappLink,
  type Custody,
  type CustodyCloseMode,
  type CustodyItemInput,
} from './api';
import { isAr, tr } from './i18n';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const field = 'rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm';
const num = (v: string | number) => Number(v || 0);

function errToast(e: unknown) {
  useToastStore.getState().addToast({ type: 'error', title: tr('تعذّر الحفظ', 'Could not save'), message: getErrorMessage(e) });
}
function okToast(title: string) {
  useToastStore.getState().addToast({ type: 'success', title });
}
const catLabel = (ar: string | null) => {
  const c = CUSTODY_CATEGORIES.find((x) => x[0] === ar);
  return c ? (isAr() ? c[0] : c[1]) : ar ?? '';
};
const OUT = new Set(['worker', 'expense', 'return', 'carry', 'to_salary']);

/* ── statement: print and WhatsApp ───────────────────────────────────────── */

function custodyText(c: Custody, projectName: string): string {
  const lines = [
    `${tr('كشف عهدة رقم', 'Float statement no.')} ${c.seq} - ${projectName}`,
    `${tr('صاحب العهدة:', 'Held by:')} ${c.worker_name}`,
    `${tr('المبلغ:', 'Amount:')} ${fmtMoney(c.amount)} (${c.issue_date})`,
    c.purpose ? `${tr('الغرض:', 'Purpose:')} ${c.purpose}` : '',
    '',
    ...c.items.map(
      (i) =>
        `${i.item_date} | ${CUSTODY_ITEM_LABEL[i.kind] ?? i.kind}${i.worker_name ? ' - ' + i.worker_name : ''}${i.category && i.kind === 'expense' ? ' - ' + catLabel(i.category) : ''}${i.note && i.note !== i.worker_name ? ' - ' + i.note : ''} | ${OUT.has(i.kind) ? '-' : '+'}${fmtMoney(i.amount)}`,
    ),
    '',
    `${tr('المصروف:', 'Spent:')} ${fmtMoney(c.spent)}`,
    `${tr('المتبقي معه:', 'Still with him:')} ${fmtMoney(c.balance)}`,
  ];
  return lines.filter((l, i) => l !== '' || i > 3).join('\n');
}

function printCustody(c: Custody, projectName: string) {
  const w = window.open('', '_blank');
  if (!w) {
    errToast(new Error(tr('اسمح للمتصفح بفتح النوافذ المنبثقة للطباعة', 'Allow pop-up windows in the browser to print')));
    return;
  }
  const esc = (s: string | null | undefined) =>
    (s ?? '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] as string);
  const rows = c.items
    .map(
      (i) =>
        `<tr><td>${i.item_date}</td><td>${esc(CUSTODY_ITEM_LABEL[i.kind] ?? i.kind)}</td><td>${esc(i.worker_name || (i.kind === 'expense' ? catLabel(i.category) : ''))}</td><td>${esc(i.note && i.note !== i.worker_name ? i.note : '')}</td><td>${OUT.has(i.kind) ? '−' : '+'}${fmtMoney(i.amount)}</td></tr>`,
    )
    .join('');
  w.document.write(`<!doctype html><html dir="${isAr() ? 'rtl' : 'ltr'}" lang="${isAr() ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${tr('عهدة', 'Float')} ${c.seq}</title>
<style>body{font-family:Tahoma,Arial,sans-serif;margin:24px;color:#111}h1{font-size:20px;margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:12px;font-size:13px}td,th{border:1px solid #999;padding:6px;text-align:start}th{background:#eee}.meta td{border:none;padding:2px 0}.sig{display:flex;justify-content:space-between;margin-top:48px}.sig div{width:30%;border-top:1px solid #333;padding-top:6px;text-align:center;font-size:13px}</style></head><body>
<h1>${tr('كشف عهدة رقم', 'Float statement no.')} ${c.seq}</h1>
<table class="meta"><tr><td>${tr('المشروع:', 'Project:')} ${esc(projectName)}</td><td>${tr('صاحب العهدة:', 'Held by:')} ${esc(c.worker_name)}</td></tr>
<tr><td>${tr('المبلغ:', 'Amount:')} ${fmtMoney(c.amount)} — ${c.issue_date}</td><td>${tr('الحالة:', 'Status:')} ${c.status === 'open' ? tr('مفتوحة', 'Open') : tr('مقفلة', 'Closed') + ' ' + (c.closed_date ?? '')}</td></tr>
${c.purpose ? `<tr><td colspan="2">${tr('الغرض:', 'Purpose:')} ${esc(c.purpose)}</td></tr>` : ''}</table>
<table><tr><th>${tr('التاريخ', 'Date')}</th><th>${tr('النوع', 'Type')}</th><th>${tr('العامل / البند', 'Worker / category')}</th><th>${tr('التفاصيل', 'Details')}</th><th>${tr('المبلغ', 'Amount')}</th></tr>${rows}
<tr><th colspan="4">${tr('المصروف', 'Spent')}</th><th>${fmtMoney(c.spent)}</th></tr>
<tr><th colspan="4">${tr('المتبقي معه', 'Still with him')}</th><th>${fmtMoney(c.balance)}</th></tr></table>
<div class="sig"><div>${tr('صاحب العهدة:', 'Holder:')} ${esc(c.worker_name)}</div><div>${tr('المحاسب', 'Accountant')}</div><div>${tr('المهندس', 'Engineer')}</div></div>
<script>window.onload=()=>window.print()</script></body></html>`);
  w.document.close();
}

/* ── one float ───────────────────────────────────────────────────────────── */

function CustodyCard({
  c,
  projectId,
  projectName,
  isManager,
  workers,
  open,
  onToggle,
}: {
  c: Custody;
  projectId: string;
  projectName: string;
  isManager: boolean;
  workers: { id: string; name: string }[];
  open: boolean;
  onToggle: () => void;
}) {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['vpay-custody', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-advances', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-payroll', projectId] });
  };
  const emptyLine = { item_date: isoDay(new Date()), kind: 'worker' as CustodyItemInput['kind'], amount: '', worker_id: '', category: 'مصروفات عامة', note: '' };
  const [f, setF] = useState(emptyLine);
  const [closeMode, setCloseMode] = useState<CustodyCloseMode | ''>('');
  const [closeDate, setCloseDate] = useState(isoDay(new Date()));
  const bal = num(c.balance);

  const add = useMutation({
    mutationFn: () =>
      api.addCustodyItem(projectId, c.id, {
        item_date: f.item_date,
        kind: f.kind,
        amount: f.amount,
        worker_id: f.kind === 'worker' ? f.worker_id : null,
        category: f.kind === 'expense' ? f.category : null,
        note: f.note.trim() || null,
      }),
    onSuccess: () => {
      okToast(tr('سُجّل السطر', 'Line recorded'));
      setF({ ...emptyLine, item_date: f.item_date, kind: f.kind, category: f.category });
      refresh();
    },
    onError: errToast,
  });
  const delItem = useMutation({
    mutationFn: (id: string) => api.deleteCustodyItem(projectId, c.id, id),
    onSuccess: refresh,
    onError: errToast,
  });
  const close = useMutation({
    mutationFn: () => api.closeCustody(projectId, c.id, { close_date: closeDate, mode: (bal === 0 ? 'none' : closeMode) as CustodyCloseMode }),
    onSuccess: () => {
      okToast(tr('أُقفلت العهدة', 'Float closed'));
      refresh();
    },
    onError: errToast,
  });
  const reopen = useMutation({
    mutationFn: () => api.reopenCustody(projectId, c.id),
    onSuccess: refresh,
    onError: errToast,
  });
  const del = useMutation({
    mutationFn: () => api.deleteCustody(projectId, c.id),
    onSuccess: refresh,
    onError: errToast,
  });

  const others = workers.filter((w) => w.id !== c.worker_id);
  const canAdd = num(f.amount) > 0 && (f.kind !== 'worker' || !!f.worker_id) && !add.isPending;
  const over = f.kind !== 'return' && num(f.amount) > bal && bal >= 0;

  return (
    <div className={`${box} space-y-3`}>
      <button type="button" className="flex w-full flex-wrap items-center justify-between gap-2 text-start" onClick={onToggle}>
        <div>
          <div className="font-semibold">
            {tr('عهدة', 'Float')} {c.seq} — {c.worker_name}
          </div>
          <div className="text-xs text-content-tertiary">
            {c.issue_date} · {fmtMoney(c.amount)}
            {c.purpose ? ` · ${c.purpose}` : ''}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {c.status === 'open' ? (
            <Badge variant={c.age_days > 14 ? 'warning' : 'blue'}>
              {tr('مفتوحة', 'Open')} · {c.age_days} {tr('يوم', 'days')}
            </Badge>
          ) : (
            <Badge variant="neutral">{tr('مقفلة', 'Closed')}</Badge>
          )}
          <span className={`font-semibold ${bal < 0 ? 'text-red-600' : ''}`}>
            {tr('المتبقي:', 'Left:')} {fmtMoney(c.balance)}
          </span>
        </div>
      </button>

      {open && (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2 text-center text-sm">
            <div className="rounded-lg bg-surface-secondary p-2">
              <div className="text-xs text-content-tertiary">{tr('المبلغ', 'Given')}</div>
              <div className="font-semibold">{fmtMoney(c.amount)}</div>
            </div>
            <div className="rounded-lg bg-surface-secondary p-2">
              <div className="text-xs text-content-tertiary">{tr('المصروف', 'Spent')}</div>
              <div className="font-semibold">{fmtMoney(c.spent)}</div>
            </div>
            <div className="rounded-lg bg-surface-secondary p-2">
              <div className="text-xs text-content-tertiary">{tr('المتبقي معه', 'Still with him')}</div>
              <div className={`font-semibold ${bal < 0 ? 'text-red-600' : ''}`}>{fmtMoney(c.balance)}</div>
            </div>
          </div>

          {c.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-content-tertiary">
                    <th className="p-1 text-start">{tr('التاريخ', 'Date')}</th>
                    <th className="p-1 text-start">{tr('النوع', 'Type')}</th>
                    <th className="p-1 text-start">{tr('التفاصيل', 'Details')}</th>
                    <th className="p-1 text-start">{tr('المبلغ', 'Amount')}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {c.items.map((i) => (
                    <tr key={i.id} className="border-t border-border-light">
                      <td className="p-1 whitespace-nowrap">{i.item_date}</td>
                      <td className="p-1">{CUSTODY_ITEM_LABEL[i.kind] ?? i.kind}</td>
                      <td className="p-1">
                        {i.worker_name || (i.kind === 'expense' ? catLabel(i.category) : '')}
                        {i.note && i.note !== i.worker_name ? <span className="text-content-tertiary"> — {i.note}</span> : null}
                      </td>
                      <td className={`p-1 whitespace-nowrap ${OUT.has(i.kind) ? '' : 'text-green-700'}`}>
                        {OUT.has(i.kind) ? '−' : '+'}
                        {fmtMoney(i.amount)}
                      </td>
                      <td className="p-1">
                        {c.status === 'open' && !i.closing && (
                          <button
                            type="button"
                            className="text-xs text-red-600"
                            onClick={() => {
                              if (confirm(tr('حذف هذا السطر؟', 'Delete this line?'))) delItem.mutate(i.id);
                            }}
                          >
                            {tr('حذف', 'Delete')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {c.status === 'open' && (
            <div className="space-y-2 rounded-lg border border-dashed border-border-light p-3">
              <div className="text-sm font-semibold">{tr('سجّل صرفاً من العهدة', 'Record spending from the float')}</div>
              <div className="flex flex-wrap gap-2">
                {(['worker', 'expense', 'return'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setF({ ...f, kind: k })}
                    className={`rounded-full border px-3 py-1 text-sm ${f.kind === k ? 'border-oe-blue bg-oe-blue/10 text-oe-blue' : 'border-border-light'}`}
                  >
                    {CUSTODY_ITEM_LABEL[k]}
                  </button>
                ))}
              </div>
              <div className="text-xs text-content-tertiary">
                {f.kind === 'worker'
                  ? tr('يُسجَّل سلفة على العامل ويُخصم من راتبه عند إقفال شهره.', 'Recorded as an advance on that worker, taken from his salary when his month is closed.')
                  : f.kind === 'expense'
                    ? tr('يُسجَّل مصروفاً على المشروع في الحسابات، تحت البند المختار.', 'Booked as a project expense in finance, under the chosen category.')
                    : tr('نقد أعاده صاحب العهدة.', 'Cash handed back by the holder.')}
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input type="date" className={field} value={f.item_date} onChange={(e) => setF({ ...f, item_date: e.target.value })} />
                <Input type="number" placeholder={tr('المبلغ', 'Amount')} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
                {f.kind === 'worker' && (
                  <select className={field} value={f.worker_id} onChange={(e) => setF({ ...f, worker_id: e.target.value })}>
                    <option value="">{tr('العامل…', 'Worker…')}</option>
                    {others.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                      </option>
                    ))}
                  </select>
                )}
                {f.kind === 'expense' && (
                  <select className={field} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                    {CUSTODY_CATEGORIES.map(([a, e]) => (
                      <option key={a} value={a}>
                        {isAr() ? a : e}
                      </option>
                    ))}
                  </select>
                )}
                <Input
                  placeholder={f.kind === 'expense' ? tr('ماذا اشترى ومن أين', 'What was bought, and where') : tr('ملاحظة', 'Note')}
                  value={f.note}
                  onChange={(e) => setF({ ...f, note: e.target.value })}
                />
              </div>
              {over && (
                <div className="text-xs text-amber-700">
                  {tr('المبلغ أكبر من المتبقي في العهدة؛ سيظهر الفرق بالسالب (صرف من جيبه).', 'More than what is left in the float; the difference will show negative (paid from his own pocket).')}
                </div>
              )}
              <Button size="sm" disabled={!canAdd} onClick={() => add.mutate()}>
                {tr('تسجيل', 'Record')}
              </Button>
            </div>
          )}

          {c.status === 'open' && isManager && (
            <div className="space-y-2 rounded-lg bg-surface-secondary p-3">
              <div className="text-sm font-semibold">{tr('إقفال العهدة', 'Close the float')}</div>
              {bal > 0 && (
                <select className={field} value={closeMode} onChange={(e) => setCloseMode(e.target.value as CustodyCloseMode)}>
                  <option value="">{tr(`المتبقي ${fmtMoney(bal)}: ماذا يحدث له؟`, `${fmtMoney(bal)} left: what happens to it?`)}</option>
                  <option value="return">{tr('أرجعه نقداً', 'He returned it in cash')}</option>
                  <option value="carry">{tr('يُنقل لعهدة جديدة معه', 'Carry it into a new float with him')}</option>
                  <option value="advance">{tr('يُحسب سلفة على راتبه', 'Count it as an advance on his salary')}</option>
                </select>
              )}
              {bal < 0 && (
                <select className={field} value={closeMode} onChange={(e) => setCloseMode(e.target.value as CustodyCloseMode)}>
                  <option value="">{tr(`صرف ${fmtMoney(-bal)} من جيبه: كيف يُسدَّد له؟`, `He paid ${fmtMoney(-bal)} from his pocket: how is he repaid?`)}</option>
                  <option value="cash">{tr('دُفع له نقداً', 'Paid to him in cash')}</option>
                  <option value="salary">{tr('يُضاف لحسابه في الرواتب', 'Credit it in payroll')}</option>
                </select>
              )}
              {bal === 0 && <div className="text-xs text-content-tertiary">{tr('العهدة مصروفة بالكامل.', 'The float is fully accounted for.')}</div>}
              <div className="flex flex-wrap items-center gap-2">
                <input type="date" className={field} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
                <Button size="sm" disabled={(bal !== 0 && !closeMode) || close.isPending} onClick={() => close.mutate()}>
                  {tr('إقفال', 'Close')}
                </Button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="ghost" onClick={() => printCustody(c, projectName)}>
              {tr('طباعة الكشف', 'Print statement')}
            </Button>
            <a
              className="inline-flex items-center rounded-lg px-3 py-1.5 text-sm text-green-700 hover:bg-green-50"
              href={whatsappLink(c.worker_phone, custodyText(c, projectName))}
              target="_blank"
              rel="noreferrer"
            >
              {tr('إرسال بالواتساب', 'Send on WhatsApp')}
            </a>
            {isManager && c.status === 'closed' && (
              <Button size="sm" variant="ghost" onClick={() => reopen.mutate()}>
                {tr('إعادة فتح', 'Reopen')}
              </Button>
            )}
            {isManager && c.items.length === 0 && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  if (confirm(tr('حذف هذه العهدة؟', 'Delete this float?'))) del.mutate();
                }}
              >
                {tr('حذف العهدة', 'Delete float')}
              </Button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── tab ─────────────────────────────────────────────────────────────────── */

export function CustodyTab({
  projectId,
  projectName,
  isManager,
  focusWorker,
}: {
  projectId: string;
  projectName: string;
  isManager: boolean;
  focusWorker?: string | null;
}) {
  const qc = useQueryClient();
  const { data: rows = [], isLoading } = useQuery({
    queryKey: ['vpay-custody', projectId],
    queryFn: () => api.custody(projectId),
  });
  const { data: workers = [] } = useQuery({
    queryKey: ['vpay-workers', projectId, false],
    queryFn: () => api.workers(projectId, false),
  });
  const [showClosed, setShowClosed] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [f, setF] = useState({ worker_id: focusWorker ?? '', issue_date: isoDay(new Date()), amount: '', purpose: '' });
  const create = useMutation({
    mutationFn: () => api.createCustody(projectId, { ...f, purpose: f.purpose.trim() || null }),
    onSuccess: (c) => {
      okToast(tr(`أُعطيت العهدة رقم ${c.seq}`, `Float no. ${c.seq} given`));
      setF({ ...f, amount: '', purpose: '' });
      setOpenId(c.id);
      qc.invalidateQueries({ queryKey: ['vpay-custody', projectId] });
    },
    onError: errToast,
  });

  const list = useMemo(
    () => rows.filter((c) => (showClosed || c.status === 'open') && (!focusWorker || c.worker_id === focusWorker)),
    [rows, showClosed, focusWorker],
  );
  const open = rows.filter((c) => c.status === 'open');
  const outstanding = open.reduce((s, c) => s + num(c.balance), 0);
  const byHolder = useMemo(() => {
    const m = new Map<string, { name: string; total: number; n: number }>();
    for (const c of open) {
      const r = m.get(c.worker_id) ?? { name: c.worker_name, total: 0, n: 0 };
      r.total += num(c.balance);
      r.n += 1;
      m.set(c.worker_id, r);
    }
    return [...m.values()].sort((a, b) => b.total - a.total);
  }, [open]);

  return (
    <div className="space-y-3">
      <div className={`${box} space-y-2`}>
        <div className="font-semibold">{tr('العهد', 'Floats')}</div>
        <div className="text-xs text-content-tertiary">
          {tr(
            'العهدة مال للشركة في يد شخص حتى يقدّم تفاصيل صرفه. لا تُخصم من راتبه. ما يدفعه لعامل يُسجَّل سلفة على ذلك العامل، وما يشتريه يُسجَّل مصروفاً للمشروع.',
            'A float is company money held by someone until he accounts for it. It is not taken from his salary. What he pays a worker becomes an advance on that worker; what he buys is booked as a project expense.',
          )}
        </div>
        <div className="text-sm">
          {tr('مجموع العهد المفتوحة:', 'Open floats total:')} <b>{fmtMoney(outstanding)}</b>
          {byHolder.length > 0 && (
            <span className="text-content-tertiary">
              {' — '}
              {byHolder.map((h) => `${h.name}: ${fmtMoney(h.total)}`).join(' · ')}
            </span>
          )}
        </div>
      </div>

      {isManager && (
        <div className={`${box} space-y-2`}>
          <div className="font-semibold">{tr('إعطاء عهدة جديدة', 'Give a new float')}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            <select className={field} value={f.worker_id} onChange={(e) => setF({ ...f, worker_id: e.target.value })}>
              <option value="">{tr('لمن؟', 'To whom?')}</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
            <input type="date" className={field} value={f.issue_date} onChange={(e) => setF({ ...f, issue_date: e.target.value })} />
            <Input type="number" placeholder={tr('المبلغ', 'Amount')} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
            <Input
              placeholder={tr('الغرض (مثلاً: حساب عمال الصبة + شراء مسامير)', 'Purpose (e.g. concrete crew wages + nails)')}
              value={f.purpose}
              onChange={(e) => setF({ ...f, purpose: e.target.value })}
            />
          </div>
          <Button size="sm" disabled={!f.worker_id || !(num(f.amount) > 0) || create.isPending} onClick={() => create.mutate()}>
            {tr('إعطاء العهدة', 'Give float')}
          </Button>
        </div>
      )}

      <div className="flex items-center justify-between">
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          {tr('إظهار العهد المقفلة', 'Show closed floats')}
        </label>
      </div>

      {isLoading ? (
        <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>
      ) : list.length === 0 ? (
        <div className={box}>{tr('لا توجد عهد مفتوحة.', 'No open floats.')}</div>
      ) : (
        list.map((c) => (
          <CustodyCard
            key={c.id}
            c={c}
            projectId={projectId}
            projectName={projectName}
            isManager={isManager}
            workers={workers}
            open={openId === c.id || list.length === 1}
            onToggle={() => setOpenId(openId === c.id ? null : c.id)}
          />
        ))
      )}
    </div>
  );
}
