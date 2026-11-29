// Variant payroll - labor cost reports (phase 5).
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button } from '@/shared/ui';
import { api, downloadCsv, fmtMoney, isoDay, monthName, PAYROLL_STATUS_LABEL, TYPE_LABEL, type WorkerType } from './api';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const field = 'rounded-lg border border-border-light bg-surface-primary px-2 py-1 text-sm';

function shiftMonth(ym: string, n: number): string {
  const [y = 2026, m = 1] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return isoDay(d).slice(0, 7);
}

const STATUS: Record<string, string> = { ...PAYROLL_STATUS_LABEL, future: 'لم يبدأ' };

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
    ['هذا الشهر', 0, 0],
    ['آخر 3 أشهر', -2, 0],
    ['آخر 6 أشهر', -5, 0],
    ['آخر 12 شهر', -11, 0],
  ];
  const t = data?.totals;
  const maxMonth = Math.max(1, ...(data?.months ?? []).map((m) => m.total));

  const exportMonths = () =>
    data &&
    downloadCsv(`تكلفة-العمالة-${data.project_name}-${data.from}-${data.to}.csv`, [
      ['الشهر', 'الحالة', 'عدد العمال', 'إجمالي الرواتب', 'حصة الشركة CNSS', 'المهام بالقطعة', 'إجمالي التكلفة', 'سلف مدفوعة', 'قروض مُعطاة', 'رواتب لم تُصرف'],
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
      ['الإجمالي', '', '', t?.gross, t?.cnss_employer, t?.tasks, t?.total, t?.advances_given, t?.loans_given, t?.salaries_unpaid],
    ]);
  const exportWorkers = () =>
    data &&
    downloadCsv(`تكلفة-العمال-${data.project_name}-${data.from}-${data.to}.csv`, [
      ['العامل', 'النوع', 'عدد الأشهر', 'أيام الحضور', 'أيام الغياب', 'إجمالي الرواتب', 'الصافي', 'سلف ومدفوعات', 'أقساط قروض', 'مهام بالقطعة', 'الإجمالي'],
      ...data.workers.map((w) => [
        w.name,
        w.type === 'task' ? 'مهام فقط' : (TYPE_LABEL[w.type as WorkerType] ?? w.type),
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
          من
          <input
            type="month"
            className={`${field} ms-1`}
            value={range.start}
            onChange={(e) => e.target.value && setRange({ ...range, start: e.target.value })}
          />
        </label>
        <label className="text-sm">
          إلى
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
        <div className={box}>تعذّر تحميل التقرير.</div>
      ) : isLoading || !data || !t ? (
        <div className={box}>جارٍ حساب التقرير…</div>
      ) : (
        <>
          <div className={`${box} space-y-3`}>
            <div className="font-semibold">
              تكلفة العمالة - {data.project_name} ({monthName(data.from)} إلى {monthName(data.to)})
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Kpi
                label="إجمالي تكلفة العمالة"
                value={fmtMoney(t.total)}
                hint={
                  data.share_of_budget !== null
                    ? `${Number(data.share_of_budget).toFixed(1)}% من ميزانية المشروع (${fmtMoney(data.budget)})`
                    : 'لا توجد ميزانية مسجّلة'
                }
                tone="text-oe-blue"
              />
              <Kpi label="الرواتب (الإجمالي)" value={fmtMoney(t.gross)} />
              <Kpi label="حصة الشركة في الضمان" value={fmtMoney(t.cnss_employer)} />
              <Kpi label="مهام بالقطعة (معتمدة)" value={fmtMoney(t.tasks)} />
              <Kpi label="رواتب معتمدة لم تُصرف" value={fmtMoney(t.salaries_unpaid)} tone={t.salaries_unpaid > 0 ? 'text-amber-700' : ''} />
              <Kpi label="مهام معتمدة لم تُصرف (الآن)" value={fmtMoney(t.tasks_unpaid)} tone={t.tasks_unpaid > 0 ? 'text-amber-700' : ''} />
              <Kpi label="قروض باقية على العمال (الآن)" value={fmtMoney(t.loans_open)} />
              <Kpi label="سلف ومصاريف أُعطيت في الفترة" value={fmtMoney(t.advances_given)} />
            </div>
            {data.share_of_labor_budget !== null && (
              <div className="text-xs text-content-secondary">
                بنود العمالة في الميزانية: {fmtMoney(data.labor_budget)}، المستهلك منها {Number(data.share_of_labor_budget).toFixed(1)}%.
              </div>
            )}
          </div>

          <div className={`${box} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">حسب الشهر</div>
              <Button size="sm" variant="secondary" onClick={exportMonths}>
                تصدير Excel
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
                      <div className="h-full bg-oe-blue" style={{ width: `${sal}%` }} title="رواتب + ضمان" />
                      <div className="h-full bg-amber-400" style={{ width: `${tsk}%` }} title="مهام بالقطعة" />
                    </div>
                    <div className="w-24 shrink-0 text-end font-medium">{fmtMoney(m.total)}</div>
                  </div>
                );
              })}
              <div className="flex gap-3 pt-1 text-xs text-content-tertiary">
                <span>
                  <span className="inline-block h-2 w-3 rounded bg-oe-blue" /> رواتب وضمان
                </span>
                <span>
                  <span className="inline-block h-2 w-3 rounded bg-amber-400" /> مهام بالقطعة
                </span>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-content-tertiary">
                  <tr>
                    <th className="p-1 text-start">الشهر</th>
                    <th className="p-1 text-start">الحالة</th>
                    <th className="p-1 text-start">العمال</th>
                    <th className="p-1 text-start">الرواتب</th>
                    <th className="p-1 text-start">ضمان الشركة</th>
                    <th className="p-1 text-start">المهام</th>
                    <th className="p-1 text-start">الإجمالي</th>
                    <th className="p-1 text-start">لم يُصرف</th>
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
              الأشهر غير المعتمدة تُحسب كمعاينة من كشوف الحضور حتى الآن، وتتغير حتى يُعتمد الشهر.
            </div>
          </div>

          <div className={`${box} space-y-2`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold">حسب العامل</div>
              <Button size="sm" variant="secondary" onClick={exportWorkers}>
                تصدير Excel
              </Button>
            </div>
            {data.workers.length === 0 ? (
              <div className="text-sm text-content-secondary">لا يوجد عمال في هذه الفترة.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-content-tertiary">
                    <tr>
                      <th className="p-1 text-start">العامل</th>
                      <th className="p-1 text-start">حضور / غياب</th>
                      <th className="p-1 text-start">الرواتب</th>
                      <th className="p-1 text-start">المهام</th>
                      <th className="p-1 text-start">الإجمالي</th>
                      <th className="p-1 text-start">سلف</th>
                      <th className="p-1 text-start">أقساط</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.workers.map((w) => (
                      <tr key={w.worker_id} className="border-t border-border-light">
                        <td className="p-1">
                          <div className="font-medium">{w.name}</div>
                          <div className="text-xs text-content-tertiary">
                            {w.type === 'task' ? 'مهام فقط (من الخارج)' : (TYPE_LABEL[w.type as WorkerType] ?? '')}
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
          <div className="font-semibold">مقارنة المشاريع في نفس الفترة</div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-content-tertiary">
                <tr>
                  <th className="p-1 text-start">المشروع</th>
                  <th className="p-1 text-start">الرواتب</th>
                  <th className="p-1 text-start">المهام</th>
                  <th className="p-1 text-start">الإجمالي</th>
                  <th className="p-1 text-start">من الميزانية</th>
                  <th className="p-1 text-start">لم يُصرف</th>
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
