// Variant payroll - labor cost reports (phase 5).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button } from '@/shared/ui';
import { api, downloadCsv, fmtMoney, isoDay, monthName, PAYROLL_STATUS_LABEL, TYPE_LABEL, type WorkerType } from './api';
import { tr } from './i18n';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const field = 'rounded-lg border border-border-light bg-surface-primary px-2 py-1 text-sm';

function shiftMonth(ym: string, n: number): string {
  const [y = 2026, m = 1] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return isoDay(d).slice(0, 7);
}

const STATUS = new Proxy({} as Record<string, string>, {
  get: (_t, k: string) => (k === 'future' ? tr('لم يبدأ', 'Not started') : PAYROLL_STATUS_LABEL[k]),
});

function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: string }) {
  return (
    <div className="rounded-lg bg-surface-secondary p-3">
      <div className="text-xs text-content-tertiary">{label}</div>
      <div className={`text-lg font-semibold ${tone ?? ''}`}>{value}</div>
      {hint && <div className="text-xs text-content-tertiary">{hint}</div>}
    </div>
  );
}

export function ReportsTab({ projectId }: { projectId: string }) {
  const thisMonth = isoDay(new Date()).slice(0, 7);
  const [range, setRange] = useState({ start: shiftMonth(thisMonth, -5), end: thisMonth });
  const { data, isLoading, error } = useQuery({
    queryKey: ['vpay-labor', projectId, range.start, range.end],
    queryFn: () => api.laborCost(projectId, range.start, range.end),
  });
  const { data: overview = [] } = useQuery({
    queryKey: ['vpay-labor-overview', range.start, range.end],
    queryFn: () => api.laborOverview(range.start, range.end),
  });

  const presets: [string, number, number][] = [
    [tr("هذا الشهر", "This month"), 0, 0],
    [tr("آخر 3 أشهر", "Last 3 months"), -2, 0],
    [tr("آخر 6 أشهر", "Last 6 months"), -5, 0],
    [tr("آخر 12 شهر", "Last 12 months"), -11, 0],
  ];
  const t = data?.totals;
  const maxMonth = Math.max(1, ...(data?.months ?? []).map((m) => m.total));

  const exportMonths = () =>
    data &&
    downloadCsv(tr(`تكلفة-العمالة-${data.project_name}-${data.from}-${data.to}.csv`, `labor-cost-${data.project_name}-${data.from}-${data.to}.csv`), [
      [tr("الشهر", "Month"), tr("الحالة", "Status"), tr("عدد العمال", "Workers"), tr("إجمالي الرواتب", "Gross salaries"), tr("حصة الشركة CNSS", "Company CNSS"), tr("المهام بالقطعة", "Piece-rate tasks"), tr("إجمالي التكلفة", "Total cost"), tr("سلف مدفوعة", "Advances paid"), tr("قروض مُعطاة", "Loans given"), tr("رواتب لم تُصرف", "Salaries not paid")],
      ...data.months.map((m) => [
        m.month,
        STATUS[m.status] ?? m.status,
        m.workers,
        m.gross,
        m.cnss_employer,
        m.tasks,
        m.total,
        m.advances_given,
        m.loans_given,
        m.salaries_unpaid,
      ]),
      [tr("الإجمالي", "Total"), '', '', t?.gross, t?.cnss_employer, t?.tasks, t?.total, t?.advances_given, t?.loans_given, t?.salaries_unpaid],
    ]);
  const exportWorkers = () =>
    data &&
    downloadCsv(tr(`تكلفة-العمال-${data.project_name}-${data.from}-${data.to}.csv`, `worker-cost-${data.project_name}-${data.from}-${data.to}.csv`), [
      [tr("العامل", "Worker"), tr("النوع", "Type"), tr("عدد الأشهر", "Months"), tr("أيام الحضور", "Days present"), tr("أيام الغياب", "Days absent"), tr("إجمالي الرواتب", "Gross salaries"), tr("الصافي", "Net"), tr("سلف ومدفوعات", "Advances & payments"), tr("أقساط قروض", "Loan installments"), tr("مهام بالقطعة", "Piece-rate tasks"), tr("الإجمالي", "Total")],
      ...data.workers.map((w) => [
        w.name,
        w.type === 'task' ? tr("مهام فقط", "Tasks only") : (TYPE_LABEL[w.type as WorkerType] ?? w.type),
        w.months,
        w.days,
        w.absent,
        w.gross,
        w.net,
        w.advances,
        w.loan_installments,
        w.tasks,
        w.total,
      ]),
    ]);

  return (
    <div className="space-y-3">
      <div className={`${box} flex flex-wrap items-center gap-2`}>
        <label className="text-sm">
          {tr("من", "From")}
          <input
            type="month"
            className={`${field} ms-1`}
            value={range.start}
            onChange={(e) => e.target.value && setRange({ ...range, start: e.target.value })}
          />
        </label>
        <label className="text-sm">
          {tr("إلى", "To")}
          <input
            type="month"
            className={`${field} ms-1`}
            value={range.end}
            onChange={(e) => e.target.value && setRange({ ...range, end: e.target.value })}
          />
        </label>
        {presets.map(([label, a, b]) => (
          <Button
            key={label}
            size="sm"
            variant={range.start === shiftMonth(thisMonth, a) && range.end === shiftMonth(thisMonth, b) ? 'primary' : 'ghost'}
            onClick={() => setRange({ start: shiftMonth(thisMonth, a), end: shiftMonth(thisMonth, b) })}
          >
            {label}
          </Button>
        ))}
      </div>

      {error ? (
        <div className={box}>{tr("تعذّر تحميل التقرير.", "Could not load the report.")}</div>
      ) : isLoading || !data || !t ? (
        <div className={box}>{tr("جارٍ حساب التقرير…", "Working out the report…")}</div>
      ) : (
        <>
          <div className={`${box} space-y-3`}>
            <div className="font-semibold">
              {tr("تكلفة العمالة -", "Labor cost -")} {data.project_name} ({monthName(data.from)} {tr("إلى", "To")} {monthName(data.to)})
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Kpi
                label={tr("إجمالي تكلفة العمالة", "Total labor cost")}
                value={fmtMoney(t.total)}
                hint={
                  data.share_of_budget !== null
                    ? tr(`${Number(data.share_of_budget).toFixed(1)}% من ميزانية المشروع (${fmtMoney(data.budget)})`, `${Number(data.share_of_budget).toFixed(1)}% of the project budget (${fmtMoney(data.budget)})`)
                    : tr("لا توجد ميزانية مسجّلة", "No budget recorded")
                }
                tone="text-oe-blue"
              />
              <Kpi label={tr("الرواتب (الإجمالي)", "Salaries (gross)")} value={fmtMoney(t.gross)} />
              <Kpi label={tr("حصة الشركة في الضمان", "Company social security")} value={fmtMoney(t.cnss_employer)} />
              <Kpi label={tr("مهام بالقطعة (معتمدة)", "Piece-rate tasks (approved)")} value={fmtMoney(t.tasks)} />
              <Kpi label={tr("رواتب معتمدة لم تُصرف", "Approved salaries not paid")} value={fmtMoney(t.salaries_unpaid)} tone={t.salaries_unpaid > 0 ? 'text-amber-700' : ''} />
              <Kpi label={tr("مهام معتمدة لم تُصرف (الآن)", "Approved tasks not paid (now)")} value={fmtMoney(t.tasks_unpaid)} tone={t.tasks_unpaid > 0 ? 'text-amber-700' : ''} />
              <Kpi label={tr("قروض باقية على العمال (الآن)", "Loans still owed by workers (now)")} value={fmtMoney(t.loans_open)} />
              <Kpi label={tr("سلف ومصاريف أُعطيت في الفترة", "Advances & expenses given in the period")} value={fmtMoney(t.advances_given)} />
            </div>
            {data.share_of_labor_budget !== null && (
              <div className="text-xs text-content-secondary">
                {tr("بنود العمالة في الميزانية:", "Labor lines in the budget:")} {fmtMoney(data.labor_budget)}{tr("، المستهلك منها", ", used")} {Number(data.share_of_labor_budget).toFixed(1)}%.
              </div>
            )}
          </div>

          <div className={`${box} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">{tr("حسب الشهر", "By month")}</div>
              <Button size="sm" variant="secondary" onClick={exportMonths}>
                {tr("تصدير Excel", "Export to Excel")}
              </Button>
            </div>
            <div className="space-y-1">
              {data.months.map((m) => {
                const sal = ((m.gross + m.cnss_employer) / maxMonth) * 100;
                const tsk = (m.tasks / maxMonth) * 100;
                return (
                  <div key={m.month} className="flex items-center gap-2 text-xs">
                    <div className="w-24 shrink-0">{monthName(m.month)}</div>
                    <div className="flex h-4 flex-1 overflow-hidden rounded bg-surface-secondary">
                      <div className="h-full bg-oe-blue" style={{ width: `${sal}%` }} title={tr("رواتب + ضمان", "Salaries + social security")} />
                      <div className="h-full bg-amber-400" style={{ width: `${tsk}%` }} title={tr("مهام بالقطعة", "Piece-rate tasks")} />
                    </div>
                    <div className="w-24 shrink-0 text-end font-medium">{fmtMoney(m.total)}</div>
                  </div>
                );
              })}
              <div className="flex gap-3 pt-1 text-xs text-content-tertiary">
                <span>
                  <span className="inline-block h-2 w-3 rounded bg-oe-blue" /> {tr("رواتب وضمان", "Salaries & social security")}
                </span>
                <span>
                  <span className="inline-block h-2 w-3 rounded bg-amber-400" /> {tr("مهام بالقطعة", "Piece-rate tasks")}
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-content-tertiary">
                  <tr>
                    <th className="p-1 text-start">{tr("الشهر", "Month")}</th>
                    <th className="p-1 text-start">{tr("الحالة", "Status")}</th>
                    <th className="p-1 text-start">{tr("العمال", "Workers")}</th>
                    <th className="p-1 text-start">{tr("الرواتب", "Salaries")}</th>
                    <th className="p-1 text-start">{tr("ضمان الشركة", "Company SS")}</th>
                    <th className="p-1 text-start">{tr("المهام", "Tasks")}</th>
                    <th className="p-1 text-start">{tr("الإجمالي", "Total")}</th>
                    <th className="p-1 text-start">{tr("لم يُصرف", "Not paid")}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.months.map((m) => (
                    <tr key={m.month} className="border-t border-border-light">
                      <td className="p-1 whitespace-nowrap">{monthName(m.month)}</td>
                      <td className="p-1">
                        <Badge variant={m.status === 'paid' ? 'success' : m.status === 'approved' ? 'warning' : 'neutral'}>
                          {STATUS[m.status] ?? m.status}
                        </Badge>
                      </td>
                      <td className="p-1">{m.workers}</td>
                      <td className="p-1">{fmtMoney(m.gross)}</td>
                      <td className="p-1">{fmtMoney(m.cnss_employer)}</td>
                      <td className="p-1">{fmtMoney(m.tasks)}</td>
                      <td className="p-1 font-semibold">{fmtMoney(m.total)}</td>
                      <td className="p-1">{m.salaries_unpaid ? fmtMoney(m.salaries_unpaid) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="text-xs text-content-tertiary">
              {tr("الأشهر غير المعتمدة تُحسب كمعاينة من كشوف الحضور حتى الآن، وتتغير حتى يُعتمد الشهر.", "Months not yet approved are a preview from the attendance sheets so far and change until the month is approved.")}
            </div>
          </div>

          <div className={`${box} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">{tr("حسب العامل", "By worker")}</div>
              <Button size="sm" variant="secondary" onClick={exportWorkers}>
                {tr("تصدير Excel", "Export to Excel")}
              </Button>
            </div>
            {data.workers.length === 0 ? (
              <div className="text-sm text-content-secondary">{tr("لا يوجد عمال في هذه الفترة.", "No workers in this period.")}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-content-tertiary">
                    <tr>
                      <th className="p-1 text-start">{tr("العامل", "Worker")}</th>
                      <th className="p-1 text-start">{tr("حضور / غياب", "Present / absent")}</th>
                      <th className="p-1 text-start">{tr("الرواتب", "Salaries")}</th>
                      <th className="p-1 text-start">{tr("المهام", "Tasks")}</th>
                      <th className="p-1 text-start">{tr("الإجمالي", "Total")}</th>
                      <th className="p-1 text-start">{tr("سلف", "Advances")}</th>
                      <th className="p-1 text-start">{tr("أقساط", "Installments")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workers.map((w) => (
                      <tr key={w.worker_id} className="border-t border-border-light">
                        <td className="p-1">
                          <div className="font-medium">{w.name}</div>
                          <div className="text-xs text-content-tertiary">
                            {w.type === 'task' ? tr("مهام فقط (من الخارج)", "Tasks only (outside)") : (TYPE_LABEL[w.type as WorkerType] ?? '')}
                          </div>
                        </td>
                        <td className="p-1 whitespace-nowrap">
                          {Number(w.days)} / {w.absent}
                        </td>
                        <td className="p-1">{fmtMoney(w.gross)}</td>
                        <td className="p-1">{w.tasks ? fmtMoney(w.tasks) : '—'}</td>
                        <td className="p-1 font-semibold">{fmtMoney(w.total)}</td>
                        <td className="p-1">{w.advances ? fmtMoney(w.advances) : '—'}</td>
                        <td className="p-1">{w.loan_installments ? fmtMoney(w.loan_installments) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {overview.length > 1 && (
        <div className={`${box} space-y-2`}>
          <div className="font-semibold">{tr("مقارنة المشاريع في نفس الفترة", "Projects compared for the same period")}</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-content-tertiary">
                <tr>
                  <th className="p-1 text-start">{tr("المشروع", "Project")}</th>
                  <th className="p-1 text-start">{tr("الرواتب", "Salaries")}</th>
                  <th className="p-1 text-start">{tr("المهام", "Tasks")}</th>
                  <th className="p-1 text-start">{tr("الإجمالي", "Total")}</th>
                  <th className="p-1 text-start">{tr("من الميزانية", "Of budget")}</th>
                  <th className="p-1 text-start">{tr("لم يُصرف", "Not paid")}</th>
                </tr>
              </thead>
              <tbody>
                {overview.map((p) => (
                  <tr key={p.project_id} className={`border-t border-border-light ${p.project_id === projectId ? 'font-semibold' : ''}`}>
                    <td className="p-1">{p.project_name}</td>
                    <td className="p-1">{fmtMoney(p.totals.gross + p.totals.cnss_employer)}</td>
                    <td className="p-1">{fmtMoney(p.totals.tasks)}</td>
                    <td className="p-1">{fmtMoney(p.totals.total)}</td>
                    <td className="p-1">{p.share_of_budget !== null ? `${Number(p.share_of_budget).toFixed(1)}%` : '—'}</td>
                    <td className="p-1">{fmtMoney(p.totals.salaries_unpaid + p.totals.tasks_unpaid)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
