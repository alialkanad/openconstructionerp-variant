// Variant - project page: everything about one project in one place.
import { useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router-dom';
import { Badge } from '@/shared/ui';
import { fetchProjectList } from '@/shared/lib/projectList';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { api, fmtMoney, monthName, PAYROLL_STATUS_LABEL, TYPE_LABEL, type ProjectHub as Hub } from './api';
import { dirOf, isAr, tr } from './i18n';

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const num = (v: string | number | null | undefined) => Number(v || 0);
const chip = 'rounded-full border border-border-light px-3 py-1.5 text-sm hover:bg-surface-secondary whitespace-nowrap';

interface ProjectRow {
  id: string;
  name: string;
  description?: string | null;
  status?: string | null;
}

type Part = 'workers' | 'custody' | 'money' | 'schedule' | 'tasks' | 'docs';

function Section({
  id,
  title,
  hint,
  open,
  onToggle,
  children,
}: {
  id: Part;
  title: string;
  hint: string;
  open: boolean;
  onToggle: (p: Part) => void;
  children: ReactNode;
}) {
  return (
    <div className={box}>
      <button type="button" className="flex w-full items-center justify-between gap-2 text-start" onClick={() => onToggle(id)}>
        <div>
          <div className="font-semibold">{title}</div>
          <div className="text-xs text-content-tertiary">{hint}</div>
        </div>
        <span className="text-content-tertiary">{open ? '−' : '+'}</span>
      </button>
      {open && <div className="mt-3">{children}</div>}
    </div>
  );
}

function Alerts({ h }: { h: Hub }) {
  const pid = h.project.id;
  if (!h.alerts.length) {
    return <div className={`${box} text-sm text-green-700`}>{tr('لا شيء ينتظرك الآن في هذا المشروع.', 'Nothing is waiting for you on this project right now.')}</div>;
  }
  return (
    <div className={`${box} space-y-2 border-amber-300`}>
      <div className="font-semibold">{tr('يحتاج انتباهك', 'Needs your attention')}</div>
      {h.alerts.map((a, i) => {
        let text = '';
        let to = '';
        switch (a.kind) {
          case 'missing_sheets':
            text = tr(`${a.count} كشف حضور لم يُسجَّل (آخرها ${a.last})`, `${a.count} attendance sheet(s) not recorded (last ${a.last})`);
            to = `/monthly-payroll?project=${pid}&tab=attendance&date=${a.last}`;
            break;
          case 'sheets_waiting':
            text = tr(`${a.count} كشف حضور بانتظار اعتمادك`, `${a.count} attendance sheet(s) waiting for your approval`);
            to = `/monthly-payroll?project=${pid}&tab=attendance&date=${a.first}`;
            break;
          case 'claims_waiting':
            text = tr(`${a.count} إنجاز مهام بالقطعة بانتظار اعتمادك`, `${a.count} piece-rate claim(s) waiting for approval`);
            to = `/monthly-payroll?project=${pid}&tab=tasks`;
            break;
          case 'old_float':
            text = tr(
              `عهدة ${a.seq} مع ${a.holder} مفتوحة منذ ${a.days} يوماً (المتبقي ${fmtMoney(a.balance)})`,
              `Float ${a.seq} with ${a.holder} open for ${a.days} days (${fmtMoney(a.balance)} left)`,
            );
            to = `/monthly-payroll?project=${pid}&tab=custody`;
            break;
          case 'late_activities':
            text = tr(`${a.count} نشاط متأخر في الجدول الزمني`, `${a.count} activities behind schedule`);
            to = `/project-timeline?project=${pid}`;
            break;
          case 'payroll_unpaid':
            text = tr(`رواتب ${monthName(a.month)} معتمدة ولم تُصرف بعد`, `${monthName(a.month)} payroll approved but not paid yet`);
            to = `/monthly-payroll?project=${pid}&tab=payroll`;
            break;
        }
        return (
          <Link key={i} to={to} className="flex items-center justify-between gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900 hover:bg-amber-100 dark:bg-amber-900/20 dark:text-amber-200">
            <span>{text}</span>
            <span>{isAr() ? '←' : '→'}</span>
          </Link>
        );
      })}
    </div>
  );
}

function Stat({ label, value, to, sub }: { label: string; value: string; to: string; sub?: string }) {
  return (
    <Link to={to} className="rounded-lg bg-surface-secondary p-3 hover:ring-1 hover:ring-oe-blue">
      <div className="text-xs text-content-tertiary">{label}</div>
      <div className="text-lg font-semibold">{value}</div>
      {sub ? <div className="text-xs text-content-tertiary">{sub}</div> : null}
    </Link>
  );
}

function ProjectPicker() {
  const { data: projects = [], isLoading } = useQuery({ queryKey: ['projects'], queryFn: () => fetchProjectList<ProjectRow[]>() });
  return (
    <div className="space-y-3" dir={dirOf()}>
      <h1 className="text-2xl font-bold text-content-primary">{tr('لوحة المشروع', 'Project page')}</h1>
      <div className="text-sm text-content-tertiary">{tr('اختر المشروع لترى كل تفاصيله في مكان واحد.', 'Choose a project to see everything about it in one place.')}</div>
      {isLoading ? (
        <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {projects.map((p) => (
            <Link key={p.id} to={`/project-hub?project=${p.id}`} className={`${box} hover:ring-1 hover:ring-oe-blue`}>
              <div className="font-semibold">{p.name}</div>
              {p.description ? <div className="mt-1 line-clamp-2 text-sm text-content-tertiary">{p.description}</div> : null}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export default function ProjectHub() {
  useTranslation();
  const [params] = useSearchParams();
  const pid = params.get('project') ?? '';
  const setActive = useProjectContextStore((s) => s.setActiveProject);
  const { data: h, isLoading, error } = useQuery({
    queryKey: ['vpay-hub', pid],
    queryFn: () => api.projectHub(pid),
    enabled: !!pid,
  });
  const [open, setOpen] = useState<Set<Part>>(() => new Set<Part>(['workers']));
  const toggle = (p: Part) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(p)) n.delete(p);
      else n.add(p);
      return n;
    });
  useEffect(() => {
    if (h) setActive(h.project.id, h.project.name);
  }, [h, setActive]);

  if (!pid) return <ProjectPicker />;
  if (isLoading) return <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>;
  if (error || !h) return <div className={box}>{tr('تعذّر تحميل المشروع.', 'Could not load the project.')}</div>;

  const pay = (tab: string, extra = '') => `/monthly-payroll?project=${pid}&tab=${tab}${extra}`;
  const m = h.money;
  const s = h.schedule;
  const maxCat = Math.max(1, ...(m.by_category ?? []).map((c) => num(c.amount)));

  return (
    <div className="space-y-4" dir={dirOf()}>
      <div>
        <Link to="/project-hub" className="text-sm text-oe-blue hover:underline">
          {isAr() ? '→' : '←'} {tr('كل المشاريع', 'All projects')}
        </Link>
        <h1 className="mt-1 text-2xl font-bold text-content-primary">{h.project.name}</h1>
        {h.project.description ? <div className="mt-1 text-sm text-content-tertiary">{h.project.description}</div> : null}
      </div>

      <div className="v-seg-tabs flex gap-2 overflow-x-auto pb-1">
        <Link className={chip} to={pay('attendance')}>{tr('حضور اليوم', "Today's attendance")}</Link>
        <Link className={chip} to={pay('advances')}>+ {tr('سلفة', 'Advance')}</Link>
        <Link className={chip} to={pay('custody')}>+ {tr('عهدة', 'Float')}</Link>
        <Link className={chip} to={pay('tasks')}>+ {tr('مهمة بالقطعة', 'Piece-rate task')}</Link>
        <Link className={chip} to={`/project-timeline?project=${pid}`}>{tr('الجدول الزمني', 'Timeline')}</Link>
        <Link className={chip} to={`/projects/${pid}`}>{tr('صفحة المشروع الأصلية', 'Original project page')}</Link>
      </div>

      <Alerts h={h} />

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat
          label={tr('العمال', 'Workers')}
          value={String(h.workers.length)}
          sub={`${tr('رواتب', 'Payroll')} ${monthName(h.month)}: ${fmtMoney(h.payroll.net)}`}
          to={pay('payroll')}
        />
        <Stat label={tr('عهد مفتوحة', 'Open floats')} value={fmtMoney(h.custody.outstanding)} sub={`${h.custody.open} ${tr('عهدة', 'float(s)')}`} to={pay('custody')} />
        <Stat
          label={tr('المصروفات', 'Expenses')}
          value={fmtMoney(m.expenses ?? 0)}
          sub={m.budget_used_pct ? `${num(m.budget_used_pct)}% ${tr('من الميزانية', 'of budget')}` : undefined}
          to="/finance"
        />
        <Stat
          label={s ? tr('الإنجاز', 'Progress') : tr('المبيعات', 'Sales')}
          value={s ? `${s.progress}%` : fmtMoney(m.sales ?? 0)}
          sub={s ? `${s.done}/${s.activities} ${tr('نشاط منجز', 'activities done')}` : undefined}
          to={s ? `/project-timeline?project=${pid}` : '/finance'}
        />
      </div>

      <Section id="workers" title={tr('العمال والرواتب', 'Workers and pay')} hint={tr(`${h.workers.length} عامل · ${PAYROLL_STATUS_LABEL[h.payroll.status]} لشهر ${monthName(h.month)}`, `${h.workers.length} workers · ${monthName(h.month)}: ${PAYROLL_STATUS_LABEL[h.payroll.status]}`)} open={open.has('workers')} onToggle={toggle}>
        {h.workers.length === 0 ? (
          <div className="text-sm">{tr('لا يوجد عمال بعد.', 'No workers yet.')} <Link className="text-oe-blue" to={pay('workers')}>{tr('أضف عمالاً', 'Add workers')}</Link></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-content-tertiary">
                  <th className="p-1 text-start">{tr('العامل', 'Worker')}</th>
                  <th className="p-1 text-start">{tr('الراتب', 'Pay')}</th>
                  <th className="p-1 text-start">{tr('هذا الشهر', 'This month')}</th>
                  <th className="p-1 text-start">{tr('المتبقي له', 'Owed')}</th>
                  <th className="p-1 text-start">{tr('عهدة', 'Float')}</th>
                </tr>
              </thead>
              <tbody>
                {h.workers.map((w) => (
                  <tr key={w.id} className="border-t border-border-light">
                    <td className="p-1">
                      <Link to={`/worker-profile?worker=${w.id}`} className="font-medium text-oe-blue hover:underline">{w.name}</Link>
                      <div className="text-xs text-content-tertiary">{[TYPE_LABEL[w.worker_type], w.trade].filter(Boolean).join(' · ')}</div>
                    </td>
                    <td className="p-1 whitespace-nowrap">{fmtMoney(w.salary)}{w.worker_type === 'daily' ? tr('/يوم', '/day') : ''}</td>
                    <td className="p-1 whitespace-nowrap">{fmtMoney(w.earned)}</td>
                    <td className={`p-1 whitespace-nowrap font-semibold ${num(w.due) < 0 ? 'text-red-600' : ''}`}>{fmtMoney(w.due)}</td>
                    <td className="p-1 whitespace-nowrap">{num(w.float_held) ? fmtMoney(w.float_held) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-2 flex flex-wrap gap-2">
              <Link className={chip} to={pay('workers')}>{tr('إدارة العمال', 'Manage workers')}</Link>
              <Link className={chip} to={pay('payroll')}>{tr('كشف الرواتب', 'Payroll sheet')}</Link>
              <Link className={chip} to={pay('reports')}>{tr('تقرير تكلفة العمالة', 'Labor cost report')}</Link>
            </div>
          </div>
        )}
      </Section>

      <Section id="custody" title={tr('العهد', 'Floats')} hint={tr(`${h.custody.open} مفتوحة · ${fmtMoney(h.custody.outstanding)}`, `${h.custody.open} open · ${fmtMoney(h.custody.outstanding)}`)} open={open.has('custody')} onToggle={toggle}>
        {h.workers.filter((w) => num(w.float_held)).map((w) => (
          <div key={w.id} className="flex justify-between border-t border-border-light py-1 text-sm">
            <Link to={`/worker-profile?worker=${w.id}&s=custody`} className="text-oe-blue">{w.name}</Link>
            <span>{fmtMoney(w.float_held)}</span>
          </div>
        ))}
        <Link className={`${chip} mt-2 inline-block`} to={pay('custody')}>{tr('صفحة العهد', 'Floats page')}</Link>
      </Section>

      <Section id="money" title={tr('المال', 'Money')} hint={tr(`مصروفات ${fmtMoney(m.expenses ?? 0)} · مبيعات ${fmtMoney(m.sales ?? 0)}`, `Expenses ${fmtMoney(m.expenses ?? 0)} · Sales ${fmtMoney(m.sales ?? 0)}`)} open={open.has('money')} onToggle={toggle}>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <div className="mb-2 text-sm font-semibold">{tr('المصروفات حسب البند', 'Expenses by category')}</div>
            {(m.by_category ?? []).length === 0 ? (
              <div className="text-sm text-content-tertiary">{tr('لا توجد مصروفات بعد.', 'No expenses yet.')}</div>
            ) : (
              (m.by_category ?? []).map((c) => (
                <div key={c.category} className="mb-2 text-sm">
                  <div className="flex justify-between">
                    <span>{c.category || tr('بدون بند', 'Uncategorised')}</span>
                    <span>{fmtMoney(c.amount)}</span>
                  </div>
                  <div className="mt-1 h-1.5 rounded bg-surface-secondary">
                    <div className="h-1.5 rounded bg-oe-blue" style={{ width: `${(num(c.amount) / maxCat) * 100}%` }} />
                  </div>
                </div>
              ))
            )}
            {num(m.budget) > 0 && (
              <div className="mt-2 text-sm">
                {tr('الميزانية:', 'Budget:')} {fmtMoney(m.budget ?? 0)} · {tr('المستخدم', 'used')} {num(m.budget_used_pct)}%
              </div>
            )}
          </div>
          <div className="space-y-1 text-sm">
            <div className="mb-2 font-semibold">{tr('المبيعات والتحصيل', 'Sales and collection')}</div>
            <div className="flex justify-between"><span>{tr('فواتير البيع', 'Sales invoices')} ({m.sales_count ?? 0})</span><span>{fmtMoney(m.sales ?? 0)}</span></div>
            <div className="flex justify-between"><span>{tr('المحصَّل', 'Collected')}</span><span className="text-green-700">{fmtMoney(m.received ?? 0)}</span></div>
            <div className="flex justify-between font-semibold"><span>{tr('باقي للتحصيل', 'Still to collect')}</span><span>{fmtMoney(m.to_collect ?? 0)}</span></div>
            <div className="flex justify-between pt-2"><span>{tr('المدفوع فعلاً من المصروفات', 'Expenses actually paid')}</span><span>{fmtMoney(m.expenses_paid ?? 0)}</span></div>
          </div>
        </div>
        <Link className={`${chip} mt-3 inline-block`} to="/finance">{tr('الحسابات والفواتير', 'Finance and invoices')}</Link>
      </Section>

      <Section
        id="schedule"
        title={tr('الجدول الزمني', 'Timeline')}
        hint={s ? tr(`إنجاز ${s.progress}% · ${s.late_count} متأخر`, `${s.progress}% done · ${s.late_count} late`) : tr('لا يوجد جدول زمني بعد', 'No schedule yet')}
        open={open.has('schedule')}
        onToggle={toggle}
      >
        {s ? (
          <div className="space-y-3 text-sm">
            <div>
              <div className="flex justify-between text-xs text-content-tertiary"><span>{s.start}</span><span>{s.end}</span></div>
              <div className="mt-1 h-2 rounded bg-surface-secondary"><div className="h-2 rounded bg-green-600" style={{ width: `${Math.min(100, s.progress)}%` }} /></div>
            </div>
            {s.late.length > 0 && (
              <div>
                <div className="font-semibold text-red-600">{tr('متأخر', 'Late')}</div>
                {s.late.map((a) => <div key={a.name + a.end} className="flex justify-between border-t border-border-light py-1"><span>{a.name}</span><span>{a.progress}% · {a.end}</span></div>)}
              </div>
            )}
            {s.running.length > 0 && (
              <div>
                <div className="font-semibold">{tr('جارٍ الآن', 'In progress')}</div>
                {s.running.map((a) => <div key={a.name + a.end} className="flex justify-between border-t border-border-light py-1"><span>{a.name}</span><span>{a.progress}%</span></div>)}
              </div>
            )}
            {s.next.length > 0 && (
              <div>
                <div className="font-semibold">{tr('القادم', 'Coming next')}</div>
                {s.next.map((a) => <div key={a.name + a.start} className="flex justify-between border-t border-border-light py-1"><span>{a.name}</span><span>{a.start}</span></div>)}
              </div>
            )}
          </div>
        ) : (
          <div className="text-sm text-content-tertiary">{tr('أضف جدولاً زمنياً من صفحة المشروع الأصلية (تبويب الجدول الزمني).', 'Add a schedule from the original project page (Schedule tab).')}</div>
        )}
        <Link className={`${chip} mt-3 inline-block`} to={`/project-timeline?project=${pid}`}>{tr('فتح الجدول الزمني وتحديث الإنجاز', 'Open the timeline and update progress')}</Link>
      </Section>

      <Section id="tasks" title={tr('مهام بالقطعة', 'Piece-rate tasks')} hint={tr(`${h.tasks.open} مفتوحة · غير مصروف ${fmtMoney(h.tasks.unpaid)}`, `${h.tasks.open} open · ${fmtMoney(h.tasks.unpaid)} unpaid`)} open={open.has('tasks')} onToggle={toggle}>
        <div className="text-sm">
          {tr('كل المهام:', 'All tasks:')} {h.tasks.total} · {tr('بانتظار الاعتماد:', 'Waiting for approval:')} {h.tasks.pending_claims}
          {h.tasks.pending_claims > 0 && <Badge variant="warning">{h.tasks.pending_claims}</Badge>}
        </div>
        <Link className={`${chip} mt-2 inline-block`} to={pay('tasks')}>{tr('صفحة المهام', 'Tasks page')}</Link>
      </Section>

      <Section id="docs" title={tr('المستندات والفريق', 'Documents and team')} hint={tr('الملفات، الصور، الكميات، أعضاء المشروع', 'Files, photos, quantities, members')} open={open.has('docs')} onToggle={toggle}>
        <div className="flex flex-wrap gap-2">
          <Link className={chip} to="/files">{tr('الملفات', 'Files')}</Link>
          <Link className={chip} to={`/projects/${pid}?tab=photos`}>{tr('الصور', 'Photos')}</Link>
          <Link className={chip} to={`/projects/${pid}?tab=overview`}>{tr('جدول الكميات', 'Bill of quantities')}</Link>
          <Link className={chip} to={`/projects/${pid}?tab=budget`}>{tr('الميزانية', 'Budget')}</Link>
          <Link className={chip} to={`/projects/${pid}/settings`}>{tr('أعضاء المشروع والإعدادات', 'Members and settings')}</Link>
        </div>
      </Section>
    </div>
  );
}
