// Variant monthly payroll - main page (workers, daily attendance, month, settings).
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button, Input } from '@/shared/ui';
import { getErrorMessage } from '@/shared/lib/api';
import { fetchProjectList } from '@/shared/lib/projectList';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { useToastStore } from '@/stores/useToastStore';
import {
  api,
  DAY_NAMES,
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

type Tab = 'attendance' | 'workers' | 'advances' | 'payroll' | 'tasks' | 'reports' | 'settings';

interface ProjectRow {
  id: string;
  name: string;
}

function useRole(): string {
  const role = useAuthStore((s) => s.userRole);
  return role ?? 'viewer';
}

function errToast(e: unknown) {
  useToastStore.getState().addToast({ type: 'error', title: 'تعذّر الحفظ', message: getErrorMessage(e) });
}

function okToast(title: string) {
  useToastStore.getState().addToast({ type: 'success', title });
}

const box = 'rounded-xl border border-border-light bg-surface-primary p-4';

export default function VariantPayrollModule() {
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
    { id: 'attendance', label: 'الحضور اليومي', show: true },
    { id: 'workers', label: 'العمال', show: true },
    { id: 'advances', label: 'السلف والمكافآت', show: true },
    { id: 'payroll', label: 'كشف الرواتب', show: true },
    { id: 'tasks', label: 'مهام بالقطعة', show: true },
    { id: 'reports', label: 'التقارير', show: true },
    { id: 'settings', label: 'الإعدادات', show: isManager },
  ];

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-content-primary">الرواتب الشهرية</h1>
        <select
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          value={projectId}
          onChange={(e) => {
            const p = projects.find((x) => x.id === e.target.value);
            if (p) setActive(p.id, p.name);
            setParam('project', e.target.value || null);
          }}
        >
          <option value="">اختر المشروع…</option>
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
                  كشوف حضور ناقصة:{' '}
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
                  بانتظار اعتمادك:{' '}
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
        <div className={box}>اختر المشروع من القائمة في الأعلى.</div>
      ) : tab === 'attendance' ? (
        <AttendanceTab projectId={projectId} day={day} onDay={(d) => setParam('date', d)} isManager={isManager} />
      ) : tab === 'workers' ? (
        <WorkersTab projectId={projectId} projects={projects} isManager={isManager} />
      ) : tab === 'advances' ? (
        <AdvancesTab projectId={projectId} isManager={isManager} />
      ) : tab === 'payroll' || tab === ('month' as Tab) ? (
        <PayrollTab projectId={projectId} isManager={isManager} />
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
      <span className="text-content-secondary">اختر من القوالب (اختياري)</span>
      <select
        className="mt-1 w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
        value=""
        onChange={(e) => {
          const t = list.find((x) => x.id === e.target.value);
          if (t) onPick(t);
        }}
      >
        <option value="">— قالب —</option>
        {list.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
            {t.worker_type === 'daily'
              ? Number(t.daily_rate) > 0
                ? ` · ${fmtMoney(t.daily_rate)} / يوم`
                : ''
              : Number(t.monthly_salary) > 0
                ? ` · ${fmtMoney(t.monthly_salary)} / شهر`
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
      okToast(submit ? 'تم إرسال الكشف للاعتماد' : 'تم حفظ الكشف');
    },
    onError: errToast,
  });
  const approve = useMutation({
    mutationFn: () => api.approve(projectId, day),
    onSuccess: (s) => {
      refresh(s);
      okToast('تم اعتماد اليوم');
    },
    onError: errToast,
  });
  const reopen = useMutation({
    mutationFn: () => api.reopen(projectId, day),
    onSuccess: (s) => {
      refresh(s);
      okToast('تمت إعادة فتح اليوم');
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
    { title: 'عمال اليومية', type: 'daily' },
    { title: 'شهري بالحضور', type: 'monthly_attendance' },
    { title: 'شهري ثابت (حاضر تلقائياً)', type: 'monthly_fixed' },
  ];

  return (
    <div className="space-y-3">
      <div className={`${box} flex flex-wrap items-center gap-2`}>
        <Button variant="secondary" size="sm" onClick={() => onDay(shiftDay(day, -1))}>
          اليوم السابق
        </Button>
        <input
          type="date"
          value={day}
          max={isoDay(new Date())}
          onChange={(e) => e.target.value && onDay(e.target.value)}
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-1.5 text-sm"
        />
        <Button variant="secondary" size="sm" onClick={() => onDay(shiftDay(day, 1))} disabled={day >= isoDay(new Date())}>
          اليوم التالي
        </Button>
        <span className="text-sm text-content-secondary">{DAY_NAMES[dt.getDay()]}</span>
        {sheet && (
          <Badge variant={sheet.status === 'approved' ? 'success' : sheet.status === 'submitted' ? 'warning' : 'neutral'}>
            {sheet.saved ? SHEET_STATUS_LABEL[sheet.status] : 'لم يُسجَّل بعد'}
          </Badge>
        )}
        <label className="ms-auto flex items-center gap-1 text-sm">
          <input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} />
          وضع سريع للجوال
        </label>
      </div>

      {sheet && !sheet.is_working_day && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
          هذا يوم عطلة (الجمعة). لا يلزم تسجيل حضور، لكن يمكنك تسجيل عمل إضافي أو دفعات إن وُجدت.
        </div>
      )}

      {isLoading ? (
        <div className={box}>جارٍ التحميل…</div>
      ) : (
        <>
          {quick && lines.length > 0 && (
            <div className={`${box} space-y-2`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <span className="font-semibold text-green-700">{totals.present} حاضر</span>
                  {' · '}
                  <span className="font-semibold text-red-600">{totals.absent} غائب</span>
                </div>
                {editable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setLines((ls) => ls.map((l) => ({ ...l, status: 'present' as LineStatus })))}
                  >
                    الكل حاضر
                  </Button>
                )}
              </div>
              <div className="text-xs text-content-tertiary">اضغط على اسم العامل لتغيير حالته. اضغط «المزيد» لنصف يوم أو إجازة أو مبلغ مدفوع.</div>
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
                              {Number(l.paid_amount) > 0 ? ` · دُفع ${fmtMoney(l.paid_amount)}` : ''}
                            </div>
                          </button>
                          <button
                            type="button"
                            disabled={!editable}
                            aria-label="حاضر"
                            onClick={() => setLine(l.worker_id, { status: 'present' })}
                            className={`h-12 w-12 rounded-full text-xl font-bold ${present ? 'bg-green-600 text-white' : 'bg-white text-green-700 border border-green-300'}`}
                          >
                            ✓
                          </button>
                          <button
                            type="button"
                            disabled={!editable}
                            aria-label="غائب"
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
                          {openRow === l.worker_id ? 'إخفاء' : 'المزيد'}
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
                                أجر اليوم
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
                              {l.worker_type === 'daily' ? 'دُفع له اليوم' : 'سلفة / مصروف اليوم'}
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
                            أجر اليوم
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
                          {l.worker_type === 'daily' ? 'دُفع له اليوم' : 'سلفة / مصروف اليوم'}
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
                          placeholder="ملاحظة"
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
            <div className={box}>لا يوجد عمال في هذا المشروع لهذا اليوم. أضف عامل يومية أو أضف العمال من تبويب «العمال».</div>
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
                  + إضافة عامل يومية لهذا اليوم
                </Button>
              )}
            </div>
          )}

          <div className={`${box} space-y-3 ${quick ? 'sticky bottom-16 z-10 shadow-lg' : ''}`}>
{!quick && (
<>
            <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
              <div>
                الحاضرون: <b>{totals.present}</b>
              </div>
              <div>
                الغائبون: <b>{totals.absent}</b>
              </div>
              <div>
                أجور اليومية: <b>{fmtMoney(totals.wages)}</b>
              </div>
              <div>
                المدفوع اليوم: <b>{fmtMoney(totals.paid)}</b>
              </div>
            </div>
            <textarea
              placeholder="ملاحظات اليوم (اختياري)"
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
                    حفظ كمسودة
                  </Button>
                  <Button variant="primary" onClick={() => save.mutate(true)} disabled={save.isPending || lines.length === 0}>
                    حفظ وإرسال للاعتماد
                  </Button>
                </>
              )}
              {sheet?.can_approve && (
                <Button variant="primary" onClick={() => approve.mutate()} disabled={approve.isPending}>
                  اعتماد اليوم
                </Button>
              )}
              {sheet?.status === 'approved' && isManager && (
                <Button variant="ghost" onClick={() => reopen.mutate()} disabled={reopen.isPending}>
                  إعادة فتح اليوم
                </Button>
              )}
            </div>
            {sheet?.submitted_by_name && (
              <div className="text-xs text-content-tertiary">
                أرسله: {sheet.submitted_by_name}
                {sheet.approved_by_name ? ` — اعتمده: ${sheet.approved_by_name}` : ''}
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
      okToast('تمت إضافة العامل');
      onDone(w);
    },
    onError: errToast,
  });
  return (
    <div className="space-y-2">
      <div className="font-semibold">عامل يومية جديد</div>
      <TemplatePicker
        onlyDaily
        onPick={(t) => {
          setTrade(t.trade ?? '');
          if (Number(t.daily_rate) > 0) setRate(String(Number(t.daily_rate)));
        }}
      />
      <div className="grid gap-2 sm:grid-cols-4">
        <Input placeholder="الاسم" value={name} onChange={(e) => setName(e.target.value)} />
        <Input placeholder="المهنة (نجار، حداد…)" value={trade} onChange={(e) => setTrade(e.target.value)} />
        <Input placeholder="الأجر اليومي" type="number" value={rate} onChange={(e) => setRate(e.target.value)} />
        <Input placeholder="الهاتف (اختياري)" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="text-xs text-content-tertiary">
        إذا كان العامل مسجلاً من قبل في مشروع آخر، انقله من تبويب «العمال» بدل إضافته مرة ثانية.
      </div>
      <div className="flex gap-2">
        <Button variant="primary" disabled={!name.trim() || create.isPending} onClick={() => create.mutate()}>
          إضافة
        </Button>
        <Button variant="ghost" onClick={() => onDone(null)}>
          إلغاء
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
      <div className="mb-2 font-semibold">آخر الكشوف</div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-content-tertiary">
            <tr>
              <th className="p-1 text-start">اليوم</th>
              <th className="p-1 text-start">الحالة</th>
              <th className="p-1 text-start">حاضر</th>
              <th className="p-1 text-start">غائب</th>
              <th className="p-1 text-start">أجور اليومية</th>
              <th className="p-1 text-start">المدفوع</th>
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
      okToast(editId ? 'تم تعديل العامل' : 'تمت إضافة العامل');
      setForm(null);
      setEditId(null);
    },
    onError: errToast,
  });

  const toggleActive = useMutation({
    mutationFn: (w: Worker) => api.updateWorker(w.id, { active: !w.active }),
    onSuccess: () => {
      invalidate();
      okToast('تم التحديث');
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
          + إضافة عامل
        </Button>
        <label className="text-sm text-content-secondary">
          <input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> إظهار
          المتوقفين
        </label>
      </div>

      {form && (
        <div className={`${box} space-y-2`}>
          <div className="font-semibold">{editId ? 'تعديل عامل' : 'عامل جديد'}</div>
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
            <Input placeholder="الاسم" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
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
                placeholder="الأجر اليومي"
                type="number"
                value={form.daily_rate ?? ''}
                onChange={(e) => setForm({ ...form, daily_rate: e.target.value })}
              />
            ) : (
              <Input
                placeholder="الراتب الشهري"
                type="number"
                value={form.monthly_salary ?? ''}
                disabled={!isManager}
                onChange={(e) => setForm({ ...form, monthly_salary: e.target.value })}
              />
            )}
            <Input placeholder="المهنة" value={form.trade ?? ''} onChange={(e) => setForm({ ...form, trade: e.target.value })} />
            <Input placeholder="الهاتف" value={form.phone ?? ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            {(!editId || isManager) && (
              <label className="text-xs text-content-secondary">
                تاريخ البدء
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
                رصيد إجازة سابق (أيام)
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
              يُحسب له الضمان الاجتماعي (CNSS)
            </label>
          )}
          {form.worker_type !== 'daily' && Number(form.monthly_salary || 0) > 0 && (
            <div className="text-xs text-content-tertiary">
              قيمة اليوم = {fmtMoney(Number(form.monthly_salary) / divisor)} (الراتب ÷ {divisor})
            </div>
          )}
          <div className="flex gap-2">
            <Button variant="primary" disabled={!form.name.trim() || saveWorker.isPending} onClick={() => saveWorker.mutate(form)}>
              حفظ
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                setForm(null);
                setEditId(null);
              }}
            >
              إلغاء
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
        <div className={box}>جارٍ التحميل…</div>
      ) : workers.length === 0 ? (
        <div className={box}>لا يوجد عمال في هذا المشروع بعد.</div>
      ) : (
        <div className={`${box} overflow-x-auto`}>
          <table className="w-full text-sm">
            <thead className="text-content-tertiary">
              <tr>
                <th className="p-2 text-start">الاسم</th>
                <th className="p-2 text-start">النوع</th>
                <th className="p-2 text-start">الأجر</th>
                <th className="p-2 text-start">CNSS</th>
                <th className="p-2 text-start">منذ</th>
                <th className="p-2 text-start">رصيد الإجازة</th>
                <th className="p-2"></th>
              </tr>
            </thead>
            <tbody>
              {workers.map((w) => (
                <tr key={w.id} className={`border-t border-border-light ${w.active ? '' : 'opacity-50'}`}>
                  <td className="p-2">
                    <div className="font-medium">{w.name}</div>
                    <div className="text-xs text-content-tertiary">{[w.trade, w.phone].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="p-2">{TYPE_LABEL[w.worker_type]}</td>
                  <td className="p-2 whitespace-nowrap">
                    {w.worker_type === 'daily' ? `${fmtMoney(w.daily_rate)} / يوم` : `${fmtMoney(w.monthly_salary)} / شهر`}
                  </td>
                  <td className="p-2">{w.cnss_enabled ? 'نعم' : '—'}</td>
                  <td className="p-2 whitespace-nowrap">{w.start_date ?? ''}</td>
                  <td className="p-2 whitespace-nowrap">
                    {(() => {
                      const lv = leaveBy.get(w.id);
                      if (!lv) return '—';
                      return (
                        <span title={`مكتسب ${Number(lv.earned)} + سابق ${Number(lv.opening)} − مأخوذ ${Number(lv.taken)}`}>
                          {Number(lv.balance)} يوم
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
                        تعديل
                      </Button>
                      {isManager && w.active && (
                        <Button size="sm" variant="ghost" onClick={() => setTransferFor(w)}>
                          نقل لمشروع
                        </Button>
                      )}
                      {isManager && (
                        <Button size="sm" variant="ghost" onClick={() => toggleActive.mutate(w)}>
                          {w.active ? 'إيقاف' : 'إعادة تفعيل'}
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
      okToast('تم نقل العامل');
      onDone();
    },
    onError: errToast,
  });
  return (
    <div className={`${box} space-y-2`}>
      <div className="font-semibold">نقل {worker.name} إلى مشروع آخر</div>
      <div className="grid gap-2 sm:grid-cols-3">
        <select
          className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          value={to}
          onChange={(e) => setTo(e.target.value)}
        >
          <option value="">المشروع الجديد…</option>
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
        <label className="text-xs text-content-secondary">
          يبدأ في المشروع الجديد من
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="ms-2 rounded-lg border border-border-light px-2 py-1 text-sm"
          />
        </label>
        <Input placeholder="سبب النقل (اختياري)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="text-xs text-content-tertiary">
        راتب الشهر يُقسم على المشروعين حسب الأيام التي عمل فيها في كل مشروع.
      </div>
      <div className="flex gap-2">
        <Button variant="primary" disabled={!to || move.isPending} onClick={() => move.mutate()}>
          نقل
        </Button>
        <Button variant="ghost" onClick={onDone}>
          إلغاء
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
      okToast('تم حفظ الإعدادات');
    },
    onError: errToast,
  });
  if (!form) return <div className={box}>جارٍ التحميل…</div>;
  const userSelect = (value: string | null, onChange: (v: string | null) => void) => (
    <select
      className="w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
      value={value ?? ''}
      onChange={(e) => onChange(e.target.value || null)}
    >
      <option value="">— لا أحد —</option>
      {users.map((u) => (
        <option key={u.id} value={u.id}>
          {u.full_name} ({u.email})
        </option>
      ))}
    </select>
  );
  return (
    <div className={`${box} space-y-4 max-w-2xl`}>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="text-sm space-y-1">
          <div>المشرف (الفورمن) — يسجل الحضور ويستلم التذكير</div>
          {userSelect(form.foreman_user_id, (v) => setForm({ ...form, foreman_user_id: v }))}
        </label>
        <label className="text-sm space-y-1">
          <div>المهندس — يعتمد الكشوف والصرف</div>
          {userSelect(form.approver_user_id, (v) => setForm({ ...form, approver_user_id: v }))}
        </label>
        <label className="text-sm space-y-1">
          <div>وقت التذكير المسائي</div>
          <input
            type="time"
            value={form.reminder_time}
            onChange={(e) => setForm({ ...form, reminder_time: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>وقت التذكير الصباحي (إذا بقي الكشف ناقصاً)</div>
          <input
            type="time"
            value={form.morning_reminder_time}
            onChange={(e) => setForm({ ...form, morning_reminder_time: e.target.value })}
            className="w-full rounded-lg border border-border-light px-3 py-2 text-sm"
          />
        </label>
        <label className="text-sm space-y-1">
          <div>عدد أيام الشهر لحساب قيمة اليوم</div>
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
          <div>نسبة الضمان الاجتماعي على العامل %</div>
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
          <div>نسبة الضمان الاجتماعي على الشركة %</div>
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
          <div>أيام الإجازة المكتسبة عن كل شهر عمل</div>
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
          تفعيل التذكير اليومي
        </label>
      </div>
      <div className="text-xs text-content-tertiary">
        العطلة الأسبوعية: الجمعة. التوقيت: جيبوتي. الضمان الاجتماعي يُحسب فقط للعمال المفعّل لهم CNSS — تأكد من النسب الرسمية من CNSS. المشرف والمهندس يجب أن يكونا أعضاء في المشروع حتى يريا هذه الصفحة.
      </div>
      <Button variant="primary" onClick={() => save.mutate()} disabled={save.isPending}>
        حفظ الإعدادات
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
      okToast('تم حفظ القالب');
    },
    onError: errToast,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteTemplate(id),
    onSuccess: () => {
      refresh();
      okToast('تم حذف القالب');
    },
    onError: errToast,
  });
  return (
    <div className="space-y-2 border-t border-border-light pt-4">
      <div className="flex items-center justify-between">
        <div>
          <div className="font-semibold">قوالب العمال</div>
          <div className="text-xs text-content-tertiary">
            يختار منها المشرف عند إضافة عامل. حدّد الأجر الافتراضي لكل قالب مرة واحدة.
          </div>
        </div>
        <Button size="sm" variant="secondary" onClick={() => setEdit({ id: null, t: { ...EMPTY_TEMPLATE } })}>
          + قالب جديد
        </Button>
      </div>
      {edit && (
        <div className="grid gap-2 rounded-lg bg-surface-secondary p-3 sm:grid-cols-2">
          <Input placeholder="اسم القالب" value={edit.t.name} onChange={(e) => setEdit({ ...edit, t: { ...edit.t, name: e.target.value } })} />
          <Input placeholder="المهنة" value={edit.t.trade ?? ''} onChange={(e) => setEdit({ ...edit, t: { ...edit.t, trade: e.target.value } })} />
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
              placeholder="الأجر اليومي"
              type="number"
              value={edit.t.daily_rate}
              onChange={(e) => setEdit({ ...edit, t: { ...edit.t, daily_rate: e.target.value || '0' } })}
            />
          ) : (
            <Input
              placeholder="الراتب الشهري"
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
            ظاهر في القائمة
          </label>
          <div className="flex gap-2 sm:col-span-2">
            <Button variant="primary" size="sm" disabled={!edit.t.name.trim() || save.isPending} onClick={() => save.mutate(edit)}>
              حفظ
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setEdit(null)}>
              إلغاء
            </Button>
          </div>
        </div>
      )}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-content-tertiary">
            <tr>
              <th className="p-1 text-start">القالب</th>
              <th className="p-1 text-start">النوع</th>
              <th className="p-1 text-start">الأجر الافتراضي</th>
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
                      ? `${fmtMoney(t.daily_rate)} / يوم`
                      : 'غير محدد'
                    : Number(t.monthly_salary) > 0
                      ? `${fmtMoney(t.monthly_salary)} / شهر`
                      : 'غير محدد'}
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
                    تعديل
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => remove.mutate(t.id)}>
                    حذف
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
