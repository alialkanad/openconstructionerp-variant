// Variant monthly payroll - main page (workers, daily attendance, month, settings).
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input } from '@/shared/ui';
import { getErrorMessage } from '@/shared/lib/api';
import { fetchProjectList } from '@/shared/lib/projectList';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { useToastStore } from '@/stores/useToastStore';
import {
  api,
  dayName,
  fmtMoney,
  isoDay,
  SHEET_STATUS_LABEL,
  STATUS_LABEL,
  TYPE_LABEL,
  type LineStatus,
  type Sheet,
  type SheetLine,
  type Template,
  type TemplateInput,
  type Worker,
  type WorkerInput,
  type WorkerType,
} from './api';
import { AdvancesTab, PayrollTab } from './PayrollTabs';
import { TasksTab } from './TasksTab';
import { ReportsTab } from './ReportsTab';
import { CustodyTab } from './CustodyTab';
import { dirOf, tr } from './i18n';
import { useTranslation } from 'react-i18next';

type Tab = 'attendance' | 'workers' | 'advances' | 'custody' | 'payroll' | 'tasks' | 'reports' | 'settings';

interface ProjectRow {
  id: string;
  name: string;
}

function useRole(): string {
  const role = useAuthStore((s) => s.userRole);
  return role ?? 'viewer';
}

function errToast(e: unknown) {
  useToastStore.getState().addToast({ type: 'error', title: tr("تعذّر الحفظ", "Could not save"), message: getErrorMessage(e) });
}

function okToast(title: string) {
  useToastStore.getState().addToast({ type: 'success', title });
}

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';

export default function VariantPayrollModule() {
  useTranslation(); // re-render when the app language changes
  const [params, setParams] = useSearchParams();
  const activeId = useProjectContextStore((s) => s.activeProjectId);
  const setActive = useProjectContextStore((s) => s.setActiveProject);
  const role = useRole();
  const isManager = role === 'admin' || role === 'manager';

  const { data: projects = [] } = useQuery({
    queryKey: ['projects'],
    queryFn: () => fetchProjectList<ProjectRow[]>(),
  });

  const projectId = params.get('project') || activeId || '';
  const tab = (params.get('tab') as Tab) || 'attendance';
  const day = params.get('date') || isoDay(new Date());

  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  useEffect(() => {
    if (params.get('project') && params.get('project') !== activeId) {
      const p = projects.find((x) => x.id === params.get('project'));
      if (p) setActive(p.id, p.name);
    }
  }, [params, projects, activeId, setActive]);

  const { data: pending = [] } = useQuery({ queryKey: ['vpay-pending'], queryFn: api.pending, refetchInterval: 120000 });

  const tabs: { id: Tab; label: string; show: boolean }[] = [
    { id: 'attendance', label: tr("الحضور اليومي", "Daily attendance"), show: true },
    { id: 'workers', label: tr("العمال", "Workers"), show: true },
    { id: 'advances', label: tr("السلف والمكافآت", "Advances & bonuses"), show: true },
    { id: 'custody', label: tr("العهد", "Floats"), show: true },
    { id: 'payroll', label: tr("كشف الرواتب", "Payroll"), show: true },
    { id: 'tasks', label: tr("مهام بالقطعة", "Piece-rate tasks"), show: true },
    { id: 'reports', label: tr("التقارير", "Reports"), show: true },
    { id: 'settings', label: tr("الإعدادات", "Settings"), show: isManager },
  ];

  return (
    <div className="space-y-4" dir={dirOf()}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-content-primary">{tr("الرواتب الشهرية", "Monthly payroll")}</h1>
        <select
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          value={projectId}
          onChange={(e) => {
            const p = projects.find((x) => x.id === e.target.value);
            if (p) setActive(p.id, p.name);
            setParam('project', e.target.value || null);
          }}
        >
          <option value="">{tr("اختر المشروع…", "Choose a project…")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {pending.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 space-y-1">
          {pending.map((p) => (
            <div key={p.project_id}>
              <b>{p.project_name}:</b>{' '}
              {p.missing_dates.length > 0 && (
                <span>
                  {tr("كشوف حضور ناقصة:", "Missing attendance sheets:")}{' '}
                  {p.missing_dates.map((d) => (
                    <button
                      key={d}
                      className="mx-1 underline"
                      onClick={() => {
                        setParam('project', p.project_id);
                        setParam('tab', 'attendance');
                        setParam('date', d);
                      }}
                    >
                      {d}
                    </button>
                  ))}
                </span>
              )}
              {p.awaiting_approval.length > 0 && (
                <span className="ms-2">
                  {tr("بانتظار اعتمادك:", "Waiting for your approval:")}{' '}
                  {p.awaiting_approval.map((d) => (
                    <button
                      key={d}
                      className="mx-1 underline"
                      onClick={() => {
                        const next = new URLSearchParams(params);
                        next.set('project', p.project_id);
                        next.set('tab', 'attendance');
                        next.set('date', d);
                        setParams(next, { replace: true });
                      }}
                    >
                      {d}
                    </button>
                  ))}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="flex gap-1 overflow-x-auto border-b border-border-light">
        {tabs
          .filter((t) => t.show)
          .map((t) => (
            <button
              key={t.id}
              onClick={() => setParam('tab', t.id)}
              className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 ${
                tab === t.id ? 'border-oe-blue text-oe-blue' : 'border-transparent text-content-secondary'
              }`}
            >
              {t.label}
            </button>
          ))}
      </div>

      {!projectId ? (
        <div className={box}>{tr("اختر المشروع من القائمة في الأعلى.", "Choose the project from the list above.")}</div>
      ) : tab === 'attendance' ? (
        <AttendanceTab projectId={projectId} day={day} onDay={(d) => setParam('date', d)} isManager={isManager} />
      ) : tab === 'workers' ? (
        <WorkersTab projectId={projectId} projects={projects} isManager={isManager} />
      ) : tab === 'advances' ? (
        <AdvancesTab projectId={projectId} isManager={isManager} />
      ) : tab === 'payroll' || tab === ('month' as Tab) ? (
        <PayrollTab projectId={projectId} isManager={isManager} />
      ) : tab === 'custody' ? (
        <CustodyTab
          projectId={projectId}
          projectName={projects.find((p) => p.id === projectId)?.name ?? ''}
          isManager={isManager}
          focusWorker={params.get('worker')}
        />
      ) : tab === 'reports' ? (
        <ReportsTab projectId={projectId} />
      ) : tab === 'tasks' ? (
        <TasksTab
          projectId={projectId}
          projectName={projects.find((p) => p.id === projectId)?.name ?? ''}
          focusTask={params.get('task')}
        />
      ) : (
        <SettingsTab projectId={projectId} />
      )}
    </div>
  );
}

/* ── Template picker ─────────────────────────────────────────────────────── */

function TemplatePicker({
  onPick,
  onlyDaily = false,
}: {
  onPick: (t: Template) => void;
  onlyDaily?: boolean;
}) {
  const { data: templates = [] } = useQuery({ queryKey: ['vpay-templates'], queryFn: () => api.templates() });
  const list = onlyDaily ? templates.filter((t) => t.worker_type === 'daily') : templates;
  if (list.length === 0) return null;
  return (
    <label className="block text-sm">
      <span className="text-content-secondary">{tr("اختر من القوالب (اختياري)", "Pick a template (optional)")}</span>
      <select
        className="mt-1 w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
        value=""
        onChange={(e) => {
          const t = list.find((x) => x.id === e.target.value);
          if (t) onPick(t);
        }}
      >
        <option value="">{tr("— قالب —", "— template —")}</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
            {t.worker_type === 'daily'
              ? Number(t.daily_rate) > 0
                ? tr(` · ${fmtMoney(t.daily_rate)} / يوم`, ` · ${fmtMoney(t.daily_rate)} / day`)
                : ''
              : Number(t.monthly_salary) > 0
                ? tr(` · ${fmtMoney(t.monthly_salary)} / شهر`, ` · ${fmtMoney(t.monthly_salary)} / month`)
                : ''}
          </option>
        ))}
      </select>
    </label>
  );
}

/* ── Attendance ─────────────────────────────────────────────────────────── */

const STATUS_ORDER: LineStatus[] = ['present', 'absent', 'half', 'paid_leave'];
const STATUS_STYLE: Record<LineStatus, string> = {
  present: 'bg-green-600 text-white',
  absent: 'bg-red-600 text-white',
  half: 'bg-amber-500 text-white',
  paid_leave: 'bg-blue-600 text-white',
};

function shiftDay(d: string, n: number): string {
  const [y = 1970, m = 1, dd = 1] = d.split('-').map(Number);
  const dt = new Date(y, m - 1, dd);
  dt.setDate(dt.getDate() + n);
  return isoDay(dt);
}

function AttendanceTab({
  projectId,
  day,
  onDay,
  isManager,
}: {
  projectId: string;
  day: string;
  onDay: (d: string) => void;
  isManager: boolean;
}) {
  const qc = useQueryClient();
  const { data: sheet, isLoading } = useQuery({
    queryKey: ['vpay-sheet', projectId, day],
    queryFn: () => api.sheet(projectId, day),
  });
  const [lines, setLines] = useState<SheetLine[]>([]);
  const [notes, setNotes] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [quick, setQuickState] = useState<boolean>(() => {
    try {
      const v = localStorage.getItem('vpay-quick');
      if (v !== null) return v === '1';
    } catch {
      /* storage blocked */
    }
    return typeof window !== 'undefined' && window.innerWidth < 640;
  });
  const setQuick = (v: boolean) => {
    setQuickState(v);
    try {
      localStorage.setItem('vpay-quick', v ? '1' : '0');
    } catch {
      /* storage blocked */
    }
  };
  const [openRow, setOpenRow] = useState<string | null>(null);

  useEffect(() => {
    if (sheet) {
      setLines(sheet.lines);
      setNotes(sheet.notes ?? '');
    }
  }, [sheet]);

  const refresh = (s?: Sheet) => {
    if (s) qc.setQueryData(['vpay-sheet', projectId, day], s);
    qc.invalidateQueries({ queryKey: ['vpay-pending'] });
    qc.invalidateQueries({ queryKey: ['vpay-sheets', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-month', projectId] });
  };

  const save = useMutation({
    mutationFn: (submit: boolean) =>
      api.saveSheet(projectId, day, {
        submit,
        notes: notes || null,
        lines: lines.map((l) => ({
          worker_id: l.worker_id,
          status: l.status,
          day_wage: String(l.day_wage || '0'),
          paid_amount: String(l.paid_amount || '0'),
          notes: l.notes,
        })),
      }),
    onSuccess: (s, submit) => {
      refresh(s);
      okToast(submit ? tr("تم إرسال الكشف للاعتماد", "Sheet sent for approval") : tr("تم حفظ الكشف", "Sheet saved"));
    },
    onError: errToast,
  });
  const approve = useMutation({
    mutationFn: () => api.approve(projectId, day),
    onSuccess: (s) => {
      refresh(s);
      okToast(tr("تم اعتماد اليوم", "Day approved"));
    },
    onError: errToast,
  });
  const reopen = useMutation({
    mutationFn: () => api.reopen(projectId, day),
    onSuccess: (s) => {
      refresh(s);
      okToast(tr("تمت إعادة فتح اليوم", "Day reopened"));
    },
    onError: errToast,
  });

  const setLine = (wid: string, patch: Partial<SheetLine>) =>
    setLines((ls) => ls.map((l) => (l.worker_id === wid ? { ...l, ...patch } : l)));

  const totals = useMemo(() => {
    let present = 0;
    let absent = 0;
    let wages = 0;
    let paid = 0;
    for (const l of lines) {
      const w = l.status === 'present' || l.status === 'paid_leave' ? 1 : l.status === 'half' ? 0.5 : 0;
      if (l.status === 'present' || l.status === 'half') present += w;
      if (l.status === 'absent') absent += 1;
      if (l.worker_type === 'daily') wages += Number(l.day_wage || 0) * w;
      paid += Number(l.paid_amount || 0);
    }
    return { present, absent, wages, paid };
  }, [lines]);

  const dt = new Date(day + 'T12:00:00');
  const editable = sheet?.can_edit ?? true;
  const groups: { title: string; type: WorkerType }[] = [
    { title: tr("عمال اليومية", "Day labourers"), type: 'daily' },
    { title: tr("شهري بالحضور", "Monthly, by attendance"), type: 'monthly_attendance' },
    { title: tr("شهري ثابت (حاضر تلقائياً)", "Monthly fixed (always present)"), type: 'monthly_fixed' },
  ];

  return (
    <div className="space-y-3">
      <div className={`${box} flex flex-wrap items-center gap-2`}>
        <Button variant="secondary" size="sm" onClick={() => onDay(shiftDay(day, -1))}>
          {tr("اليوم السابق", "Previous day")}
        </Button>
        <input
          type="date"
          value={day}
          max={isoDay(new Date())}
          onChange={(e) => e.target.value && onDay(e.target.value)}
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-1.5 text-sm"
        />
        <Button variant="secondary" size="sm" onClick={() => onDay(shiftDay(day, 1))} disabled={day >= isoDay(new Date())}>
          {tr("اليوم التالي", "Next day")}
        </Button>
        <span className="text-sm text-content-secondary">{dayName(dt.getDay())}</span>
        {sheet && (
          <Badge variant={sheet.status === 'approved' ? 'success' : sheet.status === 'submitted' ? 'warning' : 'neutral'}>
            {sheet.saved ? SHEET_STATUS_LABEL[sheet.status] : tr("لم يُسجَّل بعد", "Not recorded yet")}
          </Badge>
        )}
        <label className="ms-auto flex items-center gap-1 text-sm">
          <input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} />
          {tr("وضع سريع للجوال", "Quick phone mode")}
        </label>
      </div>

      {sheet && !sheet.is_working_day && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          {tr("هذا يوم عطلة (الجمعة). لا يلزم تسجيل حضور، لكن يمكنك تسجيل عمل إضافي أو دفعات إن وُجدت.", "This is a day off (Friday). No attendance is needed, but you can record extra work or payments if any.")}
        </div>
      )}

      {isLoading ? (
        <div className={box}>{tr("جارٍ التحميل…", "Loading…")}</div>
      ) : (
        <>
          {quick && lines.length > 0 && (
            <div className={`${box} space-y-2`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-semibold text-green-700">{totals.present} {tr("حاضر", "Present")}</span>
                  {' · '}
                  <span className="font-semibold text-red-600">{totals.absent} {tr("غائب", "Absent")}</span>
                </div>
                {editable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setLines((ls) => ls.map((l) => ({ ...l, status: 'present' as LineStatus })))}
                  >
                    {tr("الكل حاضر", "All present")}
                  </Button>
                )}
              </div>
              <div className="text-xs text-content-tertiary">{tr("اضغط على اسم العامل لتغيير حالته. اضغط «المزيد» لنصف يوم أو إجازة أو مبلغ مدفوع.", "Tap a worker’s name to change their status. Tap “More” for half day, leave or money paid.")}</div>
              <div className="space-y-2">
                {[...lines]
                  .sort((a, b) => (a.worker_type === 'monthly_fixed' ? 1 : 0) - (b.worker_type === 'monthly_fixed' ? 1 : 0))
                  .map((l) => {
                    const present = l.status === 'present';
                    const absent = l.status === 'absent';
                    const tone = present
                      ? 'border-green-400 bg-green-50'
                      : absent
                        ? 'border-red-400 bg-red-50'
                        : 'border-amber-400 bg-amber-50';
                    return (
                      <div key={l.worker_id} className={`rounded-xl border-2 p-2 ${tone}`}>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={!editable}
                            className="flex-1 py-2 text-start"
                            onClick={() => setLine(l.worker_id, { status: present ? 'absent' : 'present' })}
                          >
                            <div className="text-base font-semibold">{l.worker_name}</div>
                            <div className="text-xs text-content-secondary">
                              {STATUS_LABEL[l.status]}
                              {l.trade ? ` · ${l.trade}` : ''}
                              {Number(l.paid_amount) > 0 ? tr(` · دُفع ${fmtMoney(l.paid_amount)}`, ` · paid ${fmtMoney(l.paid_amount)}`) : ''}
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={!editable}
                            aria-label={tr("حاضر", "Present")}
                            onClick={() => setLine(l.worker_id, { status: 'present' })}
                            className={`h-12 w-12 rounded-full text-xl font-bold ${present ? 'bg-green-600 text-white' : 'bg-white text-green-700 border border-green-300'}`}
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            disabled={!editable}
                            aria-label={tr("غائب", "Absent")}
                            onClick={() => setLine(l.worker_id, { status: 'absent' })}
                            className={`h-12 w-12 rounded-full text-xl font-bold ${absent ? 'bg-red-600 text-white' : 'bg-white text-red-600 border border-red-300'}`}
                          >
                            ✗
                          </button>
                        </div>
                        <button
                          type="button"
                          className="text-xs text-content-tertiary underline"
                          onClick={() => setOpenRow(openRow === l.worker_id ? null : l.worker_id)}
                        >
                          {openRow === l.worker_id ? tr("إخفاء", "Hide") : tr("المزيد", "More")}
                        </button>
                        {openRow === l.worker_id && (
                          <div className="mt-2 space-y-2">
                            <div className="flex flex-wrap gap-1">
                              {STATUS_ORDER.map((s) => (
                                <button
                                  key={s}
                                  type="button"
                                  disabled={!editable}
                                  onClick={() => setLine(l.worker_id, { status: s })}
                                  className={`rounded-full border px-3 py-2 text-sm ${l.status === s ? STATUS_STYLE[s] : 'bg-white text-content-secondary border-border-light'}`}
                                >
                                  {STATUS_LABEL[s]}
                                </button>
                              ))}
                            </div>
                            {l.worker_type === 'daily' && (
                              <label className="block text-xs text-content-secondary">
                                {tr("أجر اليوم", "Day wage")}
                                <input
                                  type="number"
                                  inputMode="numeric"
                                  disabled={!editable}
                                  value={l.day_wage}
                                  onChange={(e) => setLine(l.worker_id, { day_wage: e.target.value })}
                                  className="mt-1 w-full rounded-lg border border-border-light px-3 py-2 text-base"
                                />
                              </label>
                            )}
                            <label className="block text-xs text-content-secondary">
                              {l.worker_type === 'daily' ? tr("دُفع له اليوم", "Paid today") : tr("سلفة / مصروف اليوم", "Advance / expense today")}
                              <input
                                type="number"
                                inputMode="numeric"
                                disabled={!editable}
                                value={l.paid_amount}
                                onChange={(e) => setLine(l.worker_id, { paid_amount: e.target.value })}
                                className="mt-1 w-full rounded-lg border border-border-light px-3 py-2 text-base"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    );
                  })}
              </div>
            </div>
          )}

          {!quick && groups.map((g) => {
            const rows = lines.filter((l) => l.worker_type === g.type);
            if (rows.length === 0) return null;
            return (
              <div key={g.type} className={box}>
                <div className="mb-2 font-semibold">
                  {g.title} <span className="text-content-tertiary">({rows.length})</span>
                </div>
                <div className="divide-y divide-border-light">
                  {rows.map((l) => (
                    <div key={l.worker_id} className="py-2 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-medium">{l.worker_name}</div>
                          {l.trade && <div className="text-xs text-content-tertiary">{l.trade}</div>}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {STATUS_ORDER.map((s) => (
                            <button
                              key={s}
                              disabled={!editable}
                              onClick={() => setLine(l.worker_id, { status: s })}
                              className={`rounded-full px-3 py-1 text-xs font-medium border ${
                                l.status === s ? STATUS_STYLE[s] : 'bg-surface-secondary text-content-secondary border-border-light'
                              }`}
                            >
                              {STATUS_LABEL[s]}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-3">
                        {l.worker_type === 'daily' && (
                          <label className="text-xs text-content-secondary">
                            {tr("أجر اليوم", "Day wage")}
                            <input
                              type="number"
                              min={0}
                              inputMode="numeric"
                              disabled={!editable}
                              value={l.day_wage}
                              onChange={(e) => setLine(l.worker_id, { day_wage: e.target.value })}
                              className="ms-2 w-28 rounded-lg border border-border-light px-2 py-1 text-sm"
                            />
                          </label>
                        )}
                        <label className="text-xs text-content-secondary">
                          {l.worker_type === 'daily' ? tr("دُفع له اليوم", "Paid today") : tr("سلفة / مصروف اليوم", "Advance / expense today")}
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            disabled={!editable}
                            value={l.paid_amount}
                            onChange={(e) => setLine(l.worker_id, { paid_amount: e.target.value })}
                            className="ms-2 w-28 rounded-lg border border-border-light px-2 py-1 text-sm"
                          />
                        </label>
                        <input
                          placeholder={tr("ملاحظة", "Note")}
                          disabled={!editable}
                          value={l.notes ?? ''}
                          onChange={(e) => setLine(l.worker_id, { notes: e.target.value })}
                          className="flex-1 min-w-[8rem] rounded-lg border border-border-light px-2 py-1 text-sm"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}

          {lines.length === 0 && (
            <div className={box}>{tr("لا يوجد عمال في هذا المشروع لهذا اليوم. أضف عامل يومية أو أضف العمال من تبويب «العمال».", "No workers on this project for this day. Add a day labourer, or add workers in the “Workers” tab.")}</div>
          )}

          {editable && (
            <div className={box}>
              {showAdd ? (
                <AddDayWorker
                  projectId={projectId}
                  day={day}
                  onDone={(w) => {
                    setShowAdd(false);
                    if (w) {
                      setLines((ls) => [
                        ...ls,
                        {
                          worker_id: w.id,
                          worker_name: w.name,
                          worker_type: w.worker_type,
                          trade: w.trade,
                          status: 'present',
                          day_wage: w.daily_rate,
                          paid_amount: '0',
                          notes: null,
                          recorded: false,
                        },
                      ]);
                    }
                  }}
                />
              ) : (
                <Button variant="secondary" onClick={() => setShowAdd(true)}>
                  {tr("+ إضافة عامل يومية لهذا اليوم", "+ Add a day labourer for this day")}
                </Button>
              )}
            </div>
          )}

          <div className={`${box} space-y-3 ${quick ? 'sticky bottom-16 z-10 shadow-lg' : ''}`}>
{!quick && (
<>
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div>
                {tr("الحاضرون:", "Present:")} <b>{totals.present}</b>
              </div>
              <div>
                {tr("الغائبون:", "Absent:")} <b>{totals.absent}</b>
              </div>
              <div>
                {tr("أجور اليومية:", "Day wages:")} <b>{fmtMoney(totals.wages)}</b>
              </div>
              <div>
                {tr("المدفوع اليوم:", "Paid today:")} <b>{fmtMoney(totals.paid)}</b>
              </div>
            </div>
            <textarea
              placeholder={tr("ملاحظات اليوم (اختياري)", "Notes for the day (optional)")}
              disabled={!editable}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
              rows={2}
            />
</>
)}
            <div className="flex flex-wrap gap-2">
              {editable && (
                <>
                  <Button variant="secondary" onClick={() => save.mutate(false)} disabled={save.isPending}>
                    {tr("حفظ كمسودة", "Save as draft")}
                  </Button>
                  <Button variant="primary" onClick={() => save.mutate(true)} disabled={save.isPending || lines.length === 0}>
                    {tr("حفظ وإرسال للاعتماد", "Save and send for approval")}
                  </Button>
                </>
              )}
              {sheet?.can_approve && (
                <Button variant="primary" onClick={() => approve.mutate()} disabled={approve.isPending}>
                  {tr("اعتماد اليوم", "Approve day")}
                </Button>
              )}
              {sheet?.status === 'approved' && isManager && (
                <Button variant="ghost" onClick={() => reopen.mutate()} disabled={reopen.isPending}>
                  {tr("إعادة فتح اليوم", "Reopen day")}
                </Button>
              )}
            </div>
            {sheet?.submitted_by_name && (
              <div className="text-xs text-content-tertiary">
                {tr("أرسله:", "Sent by:")} {sheet.submitted_by_name}
                {sheet.approved_by_name ? tr(` — اعتمده: ${sheet.approved_by_name}`, ` — approved by: ${sheet.approved_by_name}`) : ''}
              </div>
            )}
          </div>
          <RecentSheets projectId={projectId} onDay={onDay} />
        </>
      )}
    </div>
  );
}

function AddDayWorker({
  projectId,
  day,
  onDone,
}: {
  projectId: string;
  day: string;
  onDone: (w: Worker | null) => void;
}) {
  const [name, setName] = useState('');
  const [trade, setTrade] = useState('');
  const [rate, setRate] = useState('');
  const [phone, setPhone] = useState('');
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: () =>
      api.createWorker(projectId, {
        name: name.trim(),
        worker_type: 'daily',
        daily_rate: rate || '0',
        trade: trade || null,
        phone: phone || null,
        start_date: day,
      }),
    onSuccess: (w) => {
      qc.invalidateQueries({ queryKey: ['vpay-workers', projectId] });
      okToast(tr("تمت إضافة العامل", "Worker added"));
      onDone(w);
    },
    onError: errToast,
  });
  return (
    <div className="space-y-2">
      <div className="font-semibold">{tr("عامل يومية جديد", "New day labourer")}</div>
      <TemplatePicker
        onlyDaily
        onPick={(t) => {
          setTrade(t.trade ?? '');
          if (Number(t.daily_rate) > 0) setRate(String(Number(t.daily_rate)));
        }}
      />
      <div className="grid gap-2 sm:grid-cols-4">
        <Input placeholder={tr("الاسم", "Name")} value={name} onChange={(e) => setName(e.target.value)} />
        <Input placeholder={tr("المهنة (نجار، حداد…)", "Trade (carpenter, steel fixer…)")} value={trade} onChange={(e) => setTrade(e.target.value)} />
        <Input placeholder={tr("الأجر اليومي", "Daily wage")} type="number" value={rate} onChange={(e) => setRate(e.target.value)} />
        <Input placeholder={tr("الهاتف (اختياري)", "Phone (optional)")} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="text-xs text-content-tertiary">
        {tr("إذا كان العامل مسجلاً من قبل في مشروع آخر، انقله من تبويب «العمال» بدل إضافته مرة ثانية.", "If the worker is already on another project, transfer them from the “Workers” tab instead of adding them again.")}
      </div>
      <div className="flex gap-2">
        <Button variant="primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()}>
          {tr("إضافة", "Add")}
        </Button>
        <Button variant="ghost" onClick={() => onDone(null)}>
          {tr("إلغاء", "Cancel")}
        </Button>
      </div>
    </div>
  );
}

function RecentSheets({ projectId, onDay }: { projectId: string; onDay: (d: string) => void }) {
  const end = isoDay(new Date());
  const start = shiftDay(end, -30);
  const { data = [] } = useQuery({
    queryKey: ['vpay-sheets', projectId, start],
    queryFn: () => api.sheets(projectId, start, end),
  });
  if (data.length === 0) return null;
  return (
    <div className={box}>
      <div className="mb-2 font-semibold">{tr("آخر الكشوف", "Recent sheets")}</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-content-tertiary">
            <tr>
              <th className="p-1 text-start">{tr("اليوم", "Day")}</th>
              <th className="p-1 text-start">{tr("الحالة", "Status")}</th>
              <th className="p-1 text-start">{tr("حاضر", "Present")}</th>
              <th className="p-1 text-start">{tr("غائب", "Absent")}</th>
              <th className="p-1 text-start">{tr("أجور اليومية", "Day wages")}</th>
              <th className="p-1 text-start">{tr("المدفوع", "Paid")}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((s) => (
              <tr key={s.work_date} className="border-t border-border-light cursor-pointer" onClick={() => onDay(s.work_date)}>
                <td className="p-1 underline">{s.work_date}</td>
                <td className="p-1">{SHEET_STATUS_LABEL[s.status] ?? s.status}</td>
                <td className="p-1">{Number(s.present)}</td>
                <td className="p-1">{s.absent}</td>
                <td className="p-1">{fmtMoney(s.day_wages)}</td>
                <td className="p-1">{fmtMoney(s.paid_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Workers ────────────────────────────────────────────────────────────── */

const EMPTY: WorkerInput = {
  name: '',
  worker_type: 'monthly_attendance',
  monthly_salary: '',
  daily_rate: '',
  trade: '',
  phone: '',
  cnss_enabled: false,
  start_date: null,
};

function WorkersTab({
  projectId,
  projects,
  isManager,
}: {
  projectId: string;
  projects: ProjectRow[];
  isManager: boolean;
}) {
  const qc = useQueryClient();
  const [showInactive, setShowInactive] = useState(false);
  const { data: workers = [], isLoading } = useQuery({
    queryKey: ['vpay-workers', projectId, showInactive],
    queryFn: () => api.workers(projectId, showInactive),
  });
  const [form, setForm] = useState<WorkerInput | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const { data: settings } = useQuery({ queryKey: ['vpay-settings', projectId], queryFn: () => api.settings(projectId) });
  const divisor = settings?.day_divisor || 26;
  const [transferFor, setTransferFor] = useState<Worker | null>(null);
  const { data: leave = [] } = useQuery({ queryKey: ['vpay-leave', projectId], queryFn: () => api.leave(projectId) });
  const leaveBy = new Map(leave.map((l) => [l.worker_id, l]));

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['vpay-workers', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-sheet', projectId] });
    qc.invalidateQueries({ queryKey: ['vpay-month', projectId] });
  };

  const saveWorker = useMutation({
    mutationFn: (f: WorkerInput) => {
      const body: WorkerInput = {
        ...f,
        monthly_salary: f.monthly_salary || '0',
        daily_rate: f.daily_rate || '0',
        trade: f.trade || null,
        phone: f.phone || null,
        start_date: f.start_date || null,
        leave_opening: f.leave_opening || '0',
      };
      if (editId && !isManager) {
        // A foreman edits day labour only; pay terms and dates stay with management.
        delete body.start_date;
        delete body.leave_opening;
      }
      return editId ? api.updateWorker(editId, body) : api.createWorker(projectId, body);
    },
    onSuccess: () => {
      invalidate();
      qc.invalidateQueries({ queryKey: ['vpay-leave', projectId] });
      okToast(editId ? tr("تم تعديل العامل", "Worker updated") : tr("تمت إضافة العامل", "Worker added"));
      setForm(null);
      setEditId(null);
    },
    onError: errToast,
  });

  const toggleActive = useMutation({
    mutationFn: (w: Worker) => api.updateWorker(w.id, { active: !w.active }),
    onSuccess: () => {
      invalidate();
      okToast(tr("تم التحديث", "Updated"));
    },
    onError: errToast,
  });

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          onClick={() => {
            setEditId(null);
            setForm({ ...EMPTY, worker_type: isManager ? 'monthly_attendance' : 'daily' });
          }}
        >
          {tr("+ إضافة عامل", "+ Add worker")}
        </Button>
        <label className="text-sm text-content-secondary">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> {tr("إظهار المتوقفين", "Show inactive")}
        </label>
      </div>

      {form && (
        <div className={`${box} space-y-2`}>
          <div className="font-semibold">{editId ? tr("تعديل عامل", "Edit worker") : tr("عامل جديد", "New worker")}</div>
          {!editId && (
            <TemplatePicker
              onlyDaily={!isManager}
              onPick={(t) =>
                setForm({
                  ...form,
                  worker_type: t.worker_type,
                  trade: t.trade ?? '',
                  monthly_salary: Number(t.monthly_salary) > 0 ? String(Number(t.monthly_salary)) : form.monthly_salary,
                  daily_rate: Number(t.daily_rate) > 0 ? String(Number(t.daily_rate)) : form.daily_rate,
                  cnss_enabled: t.cnss_enabled,
                })
              }
            />
          )}
          <div className="grid gap-2 sm:grid-cols-3">
            <Input placeholder={tr("الاسم", "Name")} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select
              className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
              value={form.worker_type}
              disabled={!isManager}
              onChange={(e) => setForm({ ...form, worker_type: e.target.value as WorkerType })}
            >
              {(Object.keys(TYPE_LABEL) as WorkerType[]).map((k) => (
                <option key={k} value={k}>
                  {TYPE_LABEL[k]}
                </option>
              ))}
            </select>
            {form.worker_type === 'daily' ? (
              <Input
                placeholder={tr("الأجر اليومي", "Daily wage")}
                type="number"
                value={form.daily_rate ?? ''}
                onChange={(e) => setForm({ ...form, daily_rate: e.target.value })}
              />
            ) : (
              <Input
                placeholder={tr("الراتب الشهري", "Monthly salary")}
                type="number"
                value={form.monthly_salary ?? ''}
                disabled={!isManager}
                onChange={(e) => setForm({ ...form, monthly_salary: e.target.value })}
              />
            )}
            <Input placeholder={tr("المهنة", "Trade")} value={form.trade ?? ''} onChange={(e) => setForm({ ...form, trade: e.target.value })} />
            <Input placeholder={tr("الهاتف", "Phone")} value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            {(!editId || isManager) && (
              <label className="text-xs text-content-secondary">
                {tr("تاريخ البدء", "Start date")}
                <input
                  type="date"
                  value={form.start_date ?? ''}
                  onChange={(e) => setForm({ ...form, start_date: e.target.value })}
                  className="ms-2 rounded-lg border border-border-light px-2 py-1 text-sm"
                />
              </label>
            )}
            {isManager && form.worker_type !== 'daily' && (
              <label className="text-xs text-content-secondary">
                {tr("رصيد إجازة سابق (أيام)", "Earlier leave balance (days)")}
                <input
                  type="number"
                  value={form.leave_opening ?? ''}
                  onChange={(e) => setForm({ ...form, leave_opening: e.target.value })}
                  className="ms-2 w-20 rounded-lg border border-border-light px-2 py-1 text-sm"
                />
              </label>
            )}
          </div>
          {isManager && (
            <label className="block text-sm">
              <input
                type="checkbox"
                checked={!!form.cnss_enabled}
                onChange={(e) => setForm({ ...form, cnss_enabled: e.target.checked })}
              />{' '}
              {tr("يُحسب له الضمان الاجتماعي (CNSS)", "Social security (CNSS) applies")}
            </label>
          )}
          {form.worker_type !== 'daily' && Number(form.monthly_salary || 0) > 0 && (
            <div className="text-xs text-content-tertiary">
              {tr("قيمة اليوم =", "Day value =")} {fmtMoney(Number(form.monthly_salary) / divisor)} {tr("(الراتب ÷", "(salary ÷")} {divisor})
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="primary" disabled={!form.name.trim() || saveWorker.isPending} onClick={() => saveWorker.mutate(form)}>
              {tr("حفظ", "Save")}
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setForm(null);
                setEditId(null);
              }}
            >
              {tr("إلغاء", "Cancel")}
            </Button>
          </div>
        </div>
      )}

      {transferFor && (
        <TransferBox
          worker={transferFor}
          projects={projects.filter((p) => p.id !== projectId)}
          onDone={() => {
            setTransferFor(null);
            invalidate();
          }}
        />
      )}

      {isLoading ? (
        <div className={box}>{tr("جارٍ التحميل…", "Loading…")}</div>
      ) : workers.length === 0 ? (
        <div className={box}>{tr("لا يوجد عمال في هذا المشروع بعد.", "No workers on this project yet.")}</div>
      ) : (
        <div className={`${box} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="text-content-tertiary">
              <tr>
                <th className="p-2 text-start">{tr("الاسم", "Name")}</th>
                <th className="p-2 text-start">{tr("النوع", "Type")}</th>
                <th className="p-2 text-start">{tr("الأجر", "Pay")}</th>
                <th className="p-2 text-start">CNSS</th>
                <th className="p-2 text-start">{tr("منذ", "Since")}</th>
                <th className="p-2 text-start">{tr("رصيد الإجازة", "Leave balance")}</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => (
                <tr key={w.id} className={`border-t border-border-light ${w.active ? '' : 'opacity-50'}`}>
                  <td className="p-2">
                    <Link to={`/worker-profile?worker=${w.id}`} className="font-medium text-oe-blue hover:underline">{w.name}</Link>
                    <div className="text-xs text-content-tertiary">{[w.trade, w.phone].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="p-2">{TYPE_LABEL[w.worker_type]}</td>
                  <td className="p-2 whitespace-nowrap">
                    {w.worker_type === 'daily' ? tr(`${fmtMoney(w.daily_rate)} / يوم`, `${fmtMoney(w.daily_rate)} / day`) : tr(`${fmtMoney(w.monthly_salary)} / شهر`, `${fmtMoney(w.monthly_salary)} / month`)}
                  </td>
                  <td className="p-2">{w.cnss_enabled ? tr("نعم", "Yes") : '—'}</td>
                  <td className="p-2 whitespace-nowrap">{w.start_date ?? ''}</td>
                  <td className="p-2 whitespace-nowrap">
                    {(() => {
                      const lv = leaveBy.get(w.id);
                      if (!lv) return '—';
                      return (
                        <span title={tr(`مكتسب ${Number(lv.earned)} + سابق ${Number(lv.opening)} − مأخوذ ${Number(lv.taken)}`, `earned ${Number(lv.earned)} + earlier ${Number(lv.opening)} − taken ${Number(lv.taken)}`)}>
                          {Number(lv.balance)} {tr("يوم", "days")}
                        </span>
                      );
                    })()}
                  </td>
                  <td className="p-2">
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditId(w.id);
                          setForm({
                            name: w.name,
                            worker_type: w.worker_type,
                            monthly_salary: w.monthly_salary,
                            daily_rate: w.daily_rate,
                            trade: w.trade,
                            phone: w.phone,
                            cnss_enabled: w.cnss_enabled,
                            start_date: w.start_date,
                            leave_opening: w.leave_opening,
                          });
                        }}
                      >
                        {tr("تعديل", "Edit")}
                      </Button>
                      {isManager && w.active && (
                        <Button size="sm" variant="ghost" onClick={() => setTransferFor(w)}>
                          {tr("نقل لمشروع", "Transfer")}
                        </Button>
                      )}
                      {isManager && (
                        <Button size="sm" variant="ghost" onClick={() => toggleActive.mutate(w)}>
                          {w.active ? tr("إيقاف", "Deactivate") : tr("إعادة تفعيل", "Reactivate")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TransferBox({ worker, projects, onDone }: { worker: Worker; projects: ProjectRow[]; onDone: () => void }) {
  const [to, setTo] = useState('');
  const [date, setDate] = useState(isoDay(new Date()));
  const [note, setNote] = useState('');
  const move = useMutation({
    mutationFn: () => api.transfer(worker.id, { to_project_id: to, transfer_date: date, note: note || undefined }),
    onSuccess: () => {
      okToast(tr("تم نقل العامل", "Worker transferred"));
      onDone();
    },
    onError: errToast,
  });
  return (
    <div className={`${box} space-y-2`}>
      <div className="font-semibold">{tr("نقل", "Transfer")} {worker.name} {tr("إلى مشروع آخر", "to another project")}</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <select
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          <option value="">{tr("المشروع الجديد…", "New project…")}</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="text-xs text-content-secondary">
          {tr("يبدأ في المشروع الجديد من", "Starts on the new project on")}
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="ms-2 rounded-lg border border-border-light px-2 py-1 text-sm"
          />
        </label>
        <Input placeholder={tr("سبب النقل (اختياري)", "Reason (optional)")} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="text-xs text-content-tertiary">
        {tr("راتب الشهر يُقسم على المشروعين حسب الأيام التي عمل فيها في كل مشروع.", "The month’s salary is split between the two projects by the days worked on each.")}
      </div>
      <div className="flex gap-2">
        <Button variant="primary" disabled={!to || move.isPending} onClick={() => move.mutate()}>
          {tr("نقل", "Transfer")}
        </Button>
        <Button variant="ghost" onClick={onDone}>
          {tr("إلغاء", "Cancel")}
        </Button>
      </div>
    </div>
  );
}

/* ── Settings ───────────────────────────────────────────────────────────── */

function SettingsTab({ projectId }: { projectId: string }) {
  const qc = useQueryClient();
  const { data: settings } = useQuery({ queryKey: ['vpay-settings', projectId], queryFn: () => api.settings(projectId) });
  const { data: users = [] } = useQuery({ queryKey: ['vpay-users'], queryFn: api.userOptions });
  const [form, setForm] = useState<typeof settings>(undefined);
  useEffect(() => setForm(settings), [settings]);
  const save = useMutation({
    mutationFn: () => api.saveSettings(projectId, form ?? {}),
    onSuccess: (s) => {
      qc.setQueryData(['vpay-settings', projectId], s);
      okToast(tr("تم حفظ الإعدادات", "Settings saved"));
    },
    onError: errToast,
  });
  if (!form) return <div className={box}>{tr("جارٍ التحميل…", "Loading…")}</div>;
  const userSelect = (value: string | null, onChange: (v: string | null) => void) => (
    <select
      className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">{tr("— لا أحد —", "— nobody —")}</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.full_name} ({u.email})
        </option>
      ))}
    </select>
  );
  return (
    <div className={`${box} space-y-4 max-w-2xl`}>
      {useAuthStore.getState().userRole === 'admin' && (
        <Link to="/mail-settings" className="block rounded-lg bg-surface-secondary p-3 text-sm text-oe-blue hover:underline">
          {tr("إعدادات البريد (لرسائل استعادة كلمة المرور) ←", "Email settings (for password recovery) →")}
        </Link>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm space-y-1">
          <div>{tr("المشرف (الفورمن) — يسجل الحضور ويستلم التذكير", "Foreman — records attendance and gets the reminder")}</div>
          {userSelect(form.foreman_user_id, (v) => setForm({ ...form, foreman_user_id: v }))}
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("المهندس — يعتمد الكشوف والصرف", "Engineer — approves sheets and payments")}</div>
          {userSelect(form.approver_user_id, (v) => setForm({ ...form, approver_user_id: v }))}
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("وقت التذكير المسائي", "Evening reminder time")}</div>
          <input
            type="time"
            value={form.reminder_time}
            onChange={(e) => setForm({ ...form, reminder_time: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("وقت التذكير الصباحي (إذا بقي الكشف ناقصاً)", "Morning reminder time (if the sheet is still missing)")}</div>
          <input
            type="time"
            value={form.morning_reminder_time}
            onChange={(e) => setForm({ ...form, morning_reminder_time: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("عدد أيام الشهر لحساب قيمة اليوم", "Days per month for the day value")}</div>
          <input
            type="number"
            min={1}
            max={31}
            value={form.day_divisor}
            onChange={(e) => setForm({ ...form, day_divisor: Number(e.target.value) })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("نسبة الضمان الاجتماعي على العامل %", "Social security, worker share %")}</div>
          <input
            type="number"
            step="0.1"
            min={0}
            value={form.cnss_employee_rate}
            onChange={(e) => setForm({ ...form, cnss_employee_rate: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("نسبة الضمان الاجتماعي على الشركة %", "Social security, company share %")}</div>
          <input
            type="number"
            step="0.1"
            min={0}
            value={form.cnss_employer_rate}
            onChange={(e) => setForm({ ...form, cnss_employer_rate: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>{tr("أيام الإجازة المكتسبة عن كل شهر عمل", "Leave days earned per month worked")}</div>
          <input
            type="number"
            step="0.5"
            min={0}
            value={form.leave_days_per_month ?? '2.5'}
            onChange={(e) => setForm({ ...form, leave_days_per_month: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm flex items-center gap-2 pt-6">
          <input
            type="checkbox"
            checked={form.reminder_enabled}
            onChange={(e) => setForm({ ...form, reminder_enabled: e.target.checked })}
          />
          {tr("تفعيل التذكير اليومي", "Daily reminder on")}
        </label>
      </div>
      <div className="text-xs text-content-tertiary">
        {tr("العطلة الأسبوعية: الجمعة. التوقيت: جيبوتي. الضمان الاجتماعي يُحسب فقط للعمال المفعّل لهم CNSS — تأكد من النسب الرسمية من CNSS. المشرف والمهندس يجب أن يكونا أعضاء في المشروع حتى يريا هذه الصفحة.", "Weekly day off: Friday. Time zone: Djibouti. Social security applies only to workers with CNSS turned on — check the official rates with CNSS. The foreman and the engineer must be project members to see this page.")}
      </div>
      <Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>
        {tr("حفظ الإعدادات", "Save settings")}
      </Button>
      <TemplatesManager />
    </div>
  );
}

const EMPTY_TEMPLATE: TemplateInput = {
  name: '',
  worker_type: 'daily',
  trade: '',
  monthly_salary: '0',
  daily_rate: '0',
  cnss_enabled: false,
  sort_order: 100,
  active: true,
};

function TemplatesManager() {
  const qc = useQueryClient();
  const { data: templates = [] } = useQuery({
    queryKey: ['vpay-templates', 'all'],
    queryFn: () => api.templates(true),
  });
  const [edit, setEdit] = useState<{ id: string | null; t: TemplateInput } | null>(null);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['vpay-templates'] });
  };
  const save = useMutation({
    mutationFn: (e: { id: string | null; t: TemplateInput }) =>
      e.id ? api.updateTemplate(e.id, e.t) : api.createTemplate(e.t),
    onSuccess: () => {
      refresh();
      setEdit(null);
      okToast(tr("تم حفظ القالب", "Template saved"));
    },
    onError: errToast,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteTemplate(id),
    onSuccess: () => {
      refresh();
      okToast(tr("تم حذف القالب", "Template deleted"));
    },
    onError: errToast,
  });
  return (
    <div className="space-y-2 border-t border-border-light pt-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold">{tr("قوالب العمال", "Worker templates")}</div>
          <div className="text-xs text-content-tertiary">
            {tr("يختار منها المشرف عند إضافة عامل. حدّد الأجر الافتراضي لكل قالب مرة واحدة.", "The foreman picks from these when adding a worker. Set each template’s default pay once.")}
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEdit({ id: null, t: { ...EMPTY_TEMPLATE } })}>
          {tr("+ قالب جديد", "+ New template")}
        </Button>
      </div>
      {edit && (
        <div className="grid gap-2 rounded-lg bg-surface-secondary p-3 sm:grid-cols-2">
          <Input placeholder={tr("اسم القالب", "Template name")} value={edit.t.name} onChange={(e) => setEdit({ ...edit, t: { ...edit.t, name: e.target.value } })} />
          <Input placeholder={tr("المهنة", "Trade")} value={edit.t.trade ?? ''} onChange={(e) => setEdit({ ...edit, t: { ...edit.t, trade: e.target.value } })} />
          <select
            className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
            value={edit.t.worker_type}
            onChange={(e) => setEdit({ ...edit, t: { ...edit.t, worker_type: e.target.value as WorkerType } })}
          >
            {(Object.keys(TYPE_LABEL) as WorkerType[]).map((k) => (
              <option key={k} value={k}>
                {TYPE_LABEL[k]}
              </option>
            ))}
          </select>
          {edit.t.worker_type === 'daily' ? (
            <Input
              placeholder={tr("الأجر اليومي", "Daily wage")}
              type="number"
              value={edit.t.daily_rate}
              onChange={(e) => setEdit({ ...edit, t: { ...edit.t, daily_rate: e.target.value || '0' } })}
            />
          ) : (
            <Input
              placeholder={tr("الراتب الشهري", "Monthly salary")}
              type="number"
              value={edit.t.monthly_salary}
              onChange={(e) => setEdit({ ...edit, t: { ...edit.t, monthly_salary: e.target.value || '0' } })}
            />
          )}
          <label className="text-sm">
            <input
              type="checkbox"
              checked={edit.t.cnss_enabled}
              onChange={(e) => setEdit({ ...edit, t: { ...edit.t, cnss_enabled: e.target.checked } })}
            />{' '}
            CNSS
          </label>
          <label className="text-sm">
            <input
              type="checkbox"
              checked={edit.t.active}
              onChange={(e) => setEdit({ ...edit, t: { ...edit.t, active: e.target.checked } })}
            />{' '}
            {tr("ظاهر في القائمة", "Shown in the list")}
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button variant="primary" size="sm" disabled={!edit.t.name.trim() || save.isPending} onClick={() => save.mutate(edit)}>
              {tr("حفظ", "Save")}
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEdit(null)}>
              {tr("إلغاء", "Cancel")}
            </Button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-content-tertiary">
            <tr>
              <th className="p-1 text-start">{tr("القالب", "Template")}</th>
              <th className="p-1 text-start">{tr("النوع", "Type")}</th>
              <th className="p-1 text-start">{tr("الأجر الافتراضي", "Default pay")}</th>
              <th className="p-1"></th>
            </tr>
          </thead>
          <tbody>
            {templates.map((t) => (
              <tr key={t.id} className={`border-t border-border-light ${t.active ? '' : 'opacity-50'}`}>
                <td className="p-1">{t.name}</td>
                <td className="p-1">{TYPE_LABEL[t.worker_type]}</td>
                <td className="p-1">
                  {t.worker_type === 'daily'
                    ? Number(t.daily_rate) > 0
                      ? tr(`${fmtMoney(t.daily_rate)} / يوم`, `${fmtMoney(t.daily_rate)} / day`)
                      : tr("غير محدد", "Not set")
                    : Number(t.monthly_salary) > 0
                      ? tr(`${fmtMoney(t.monthly_salary)} / شهر`, `${fmtMoney(t.monthly_salary)} / month`)
                      : tr("غير محدد", "Not set")}
                </td>
                <td className="p-1 whitespace-nowrap">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setEdit({
                        id: t.id,
                        t: {
                          name: t.name,
                          worker_type: t.worker_type,
                          trade: t.trade,
                          monthly_salary: t.monthly_salary,
                          daily_rate: t.daily_rate,
                          cnss_enabled: t.cnss_enabled,
                          sort_order: t.sort_order,
                          active: t.active,
                        },
                      })
                    }
                  >
                    {tr("تعديل", "Edit")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(t.id)}>
                    {tr("حذف", "Delete")}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
