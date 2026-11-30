// Variant - project timeline made for phones.
//
// Reads the project's schedule (the same data as the 4D Schedule Gantt) and
// shows it as cards: where the project stands today, what is running now,
// what is late and what comes next. Progress can be updated with one tap.
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Button } from '@/shared/ui';
import { apiGet, apiPatch, getErrorMessage } from '@/shared/lib/api';
import { fetchProjectList } from '@/shared/lib/projectList';
import { useProjectContextStore } from '@/stores/useProjectContextStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { useToastStore } from '@/stores/useToastStore';
import { useTranslation } from 'react-i18next';
import { dirOf, isAr, tr } from './i18n';
import { TimelinePrintPanel } from './TimelinePrint';

interface ProjectRow {
  id: string;
  name: string;
}
interface Schedule {
  id: string;
  name: string;
  start_date: string | null;
  end_date: string | null;
  status: string;
}
interface Activity {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  duration_days: number;
  progress_pct: number;
  parent_id: string | null;
  wbs_code: string;
  activity_type: string;
  status: string;
  assignee_name?: string | null;
  assignee_text?: string | null;
}
interface Gantt {
  activities: Activity[];
  summary: { total_activities: number; completed: number; in_progress: number; delayed: number; not_started: number };
}

const S = '/v1/schedule';
const box = 'rounded-xl border border-border-light bg-surface-primary p-4';
const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAY = 86400000;

const toDate = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00`);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthsOf = () => (isAr() ? AR_MONTHS : EN_MONTHS);
function fmt(s: string | null | undefined, withYear = true): string {
  if (!s) return '—';
  const d = toDate(s);
  return `${d.getDate()} ${monthsOf()[d.getMonth()]}${withYear ? ` ${d.getFullYear()}` : ''}`;
}
const days = (a: Date, b: Date) => Math.round((b.getTime() - a.getTime()) / DAY);

type State = 'done' | 'late' | 'running' | 'should_start' | 'upcoming';

function stateOf(a: Activity, today: string): State {
  const p = Number(a.progress_pct) || 0;
  if (p >= 100 || a.status === 'completed') return 'done';
  if (a.end_date.slice(0, 10) < today) return 'late';
  if (a.start_date.slice(0, 10) <= today) return p > 0 ? 'running' : 'should_start';
  return 'upcoming';
}

const STATE: Record<State, { label: [string, string]; badge: 'success' | 'error' | 'blue' | 'warning' | 'neutral'; bar: string }> = {
  done: { label: ['منجز', 'Done'], badge: 'success', bar: 'bg-green-500' },
  late: { label: ['متأخر', 'Late'], badge: 'error', bar: 'bg-red-500' },
  running: { label: ['جارٍ الآن', 'In progress'], badge: 'blue', bar: 'bg-oe-blue' },
  should_start: { label: ['كان يجب أن يبدأ', 'Should have started'], badge: 'warning', bar: 'bg-amber-500' },
  upcoming: { label: ['قادم', 'Upcoming'], badge: 'neutral', bar: 'bg-gray-400' },
};

type Filter = 'now' | 'late' | 'next' | 'done' | 'all';

function toastErr(e: unknown) {
  useToastStore.getState().addToast({ type: 'error', title: tr('تعذّر الحفظ', 'Could not save'), message: getErrorMessage(e) });
}

function ActivityCard({
  a,
  today,
  span,
  canEdit,
  open,
  onToggle,
  onSaved,
  onPrint,
}: {
  onPrint: () => void;
  a: Activity;
  today: string;
  span: { start: Date; end: Date };
  canEdit: boolean;
  open: boolean;
  onToggle: () => void;
  onSaved: () => void;
}) {
  useTranslation();
  const st = stateOf(a, today);
  const p = Math.round((Number(a.progress_pct) || 0) * 10) / 10;
  const [val, setVal] = useState(p);
  useEffect(() => setVal(p), [p]);
  const save = useMutation({
    mutationFn: (v: number) => apiPatch<Activity>(`${S}/activities/${a.id}/progress/`, { progress_pct: v }),
    onSuccess: () => {
      useToastStore.getState().addToast({ type: 'success', title: tr('تم تحديث نسبة الإنجاز', 'Progress updated') });
      onSaved();
    },
    onError: toastErr,
  });
  const total = Math.max(1, days(span.start, span.end));
  const left = Math.max(0, (days(span.start, toDate(a.start_date)) / total) * 100);
  const width = Math.max(1.5, (Math.max(1, days(toDate(a.start_date), toDate(a.end_date))) / total) * 100);
  const todayPos = Math.min(100, Math.max(0, (days(span.start, toDate(today)) / total) * 100));
  const endIn = days(toDate(today), toDate(a.end_date));
  const startIn = days(toDate(today), toDate(a.start_date));
  const milestone = a.activity_type === 'milestone';
  const who = a.assignee_name || a.assignee_text;

  return (
    <div
      className={`rounded-xl border bg-surface-primary p-3 ${
        st === 'late' ? 'border-red-300' : st === 'running' ? 'border-blue-300' : st === 'should_start' ? 'border-amber-300' : 'border-border-light'
      }`}
    >
      <button type="button" className="w-full text-start" onClick={onToggle}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="text-base font-semibold leading-snug">
              {milestone && <span className="text-amber-600">◆ </span>}
              {a.name}
            </div>
            <div className="mt-0.5 text-xs text-content-secondary">
              {milestone ? fmt(a.start_date) : `${fmt(a.start_date, false)} ${isAr() ? "←" : "→"} ${fmt(a.end_date)}`}
              {!milestone && a.duration_days ? ` · ${a.duration_days} ${tr('يوم عمل', 'working days')}` : ''}
            </div>
          </div>
          <Badge variant={STATE[st].badge}>{tr(...STATE[st].label)}</Badge>
        </div>

        {!milestone && (
          <div className="mt-2 flex items-center gap-2">
            <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-surface-secondary">
              <div className={`h-full rounded-full ${STATE[st].bar}`} style={{ width: `${p}%` }} />
            </div>
            <div className="w-12 text-end text-sm font-semibold">{p}%</div>
          </div>
        )}

        <div className="relative mt-2 h-1.5 rounded bg-surface-secondary" title={tr('موقع النشاط في مدة المشروع', 'Where this activity sits in the project')}>
          <div className={`absolute h-1.5 rounded ${STATE[st].bar} opacity-60`} style={{ insetInlineStart: `${left}%`, width: `${width}%` }} />
          <div className="absolute -top-1 h-3.5 w-0.5 bg-red-600" style={{ insetInlineStart: `${todayPos}%` }} />
        </div>

        <div className="mt-1 text-xs text-content-tertiary">
          {st === 'late' && tr(`انتهى موعده قبل ${Math.abs(endIn)} يوم`, `Was due ${Math.abs(endIn)} days ago`)}
          {st === 'running' && (endIn >= 0 ? tr(`باقي ${endIn} يوم على موعد الانتهاء`, `${endIn} days left to finish`) : '')}
          {st === 'should_start' && tr(`موعد البدء كان قبل ${Math.abs(startIn)} يوم`, `Was due to start ${Math.abs(startIn)} days ago`)}
          {st === 'upcoming' && tr(`يبدأ بعد ${startIn} يوم`, `Starts in ${startIn} days`)}
          {st === 'done' && tr('اكتمل', 'Complete')}
          {who ? ` · ${who}` : ''}
        </div>
      </button>

      {open && canEdit && !milestone && (
        <div className="mt-3 space-y-2 border-t border-border-light pt-3">
          <div className="text-sm font-medium">{tr('تحديث نسبة الإنجاز', 'Update progress')}: {val}%</div>
          <input
            type="range"
            min={0}
            max={100}
            step={5}
            value={val}
            onChange={(e) => setVal(Number(e.target.value))}
            className="w-full"
          />
          <div className="flex flex-wrap gap-2">
            {[0, 25, 50, 75, 100].map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVal(v)}
                className={`rounded-full border px-3 py-1.5 text-sm ${val === v ? 'border-oe-blue bg-blue-50 text-oe-blue' : 'border-border-light'}`}
              >
                {v}%
              </button>
            ))}
          </div>
          <Button variant="primary" disabled={val === p || save.isPending} onClick={() => save.mutate(val)}>
            {tr('حفظ النسبة', 'Save progress')}
          </Button>
        </div>
      )}
      {open && (
        <div className="mt-2">
          <Button size="sm" variant="ghost" onClick={onPrint}>
            {tr('معاينة وطباعة جدول هذه المهمة', "Preview and print this task's timeline")}
          </Button>
        </div>
      )}
      {open && canEdit && milestone && st !== 'done' && (
        <div className="mt-3 border-t border-border-light pt-3">
          <Button variant="primary" disabled={save.isPending} onClick={() => save.mutate(100)}>
            {tr('تم الوصول لهذا الحدث', 'Milestone reached')}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function ProjectTimeline() {
  useTranslation();
  const [params, setParams] = useSearchParams();
  const qc = useQueryClient();
  const activeId = useProjectContextStore((s) => s.activeProjectId);
  const setActive = useProjectContextStore((s) => s.setActiveProject);
  const role = useAuthStore((s) => s.userRole) ?? 'viewer';
  const canEdit = role !== 'viewer';
  const today = iso(new Date());

  const { data: projects = [] } = useQuery({ queryKey: ['projects'], queryFn: () => fetchProjectList<ProjectRow[]>() });
  const projectId = params.get('project') || activeId || projects[0]?.id || '';
  const setParam = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v === null) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const { data: schedules = [], isLoading: loadingSchedules } = useQuery({
    queryKey: ['vtl-schedules', projectId],
    queryFn: () =>
      apiGet<{ items: Schedule[] }>(`${S}/schedules/?project_id=${projectId}&limit=50&offset=0&archive_state=current`).then(
        (r) => r.items ?? [],
      ),
    enabled: !!projectId,
  });
  const scheduleId =
    params.get('schedule') && schedules.some((s) => s.id === params.get('schedule'))
      ? (params.get('schedule') as string)
      : (schedules.find((s) => s.status === 'active') ?? schedules[0])?.id;
  const { data: gantt, isLoading } = useQuery({
    queryKey: ['vtl-gantt', scheduleId],
    queryFn: () => apiGet<Gantt>(`${S}/schedules/${scheduleId}/gantt/`),
    enabled: !!scheduleId,
  });

  const [filter, setFilter] = useState<Filter>('now');
  const [openId, setOpenId] = useState<string | null>(null);
  const [printIds, setPrintIds] = useState<string[] | null>(null);

  const acts = useMemo(
    () =>
      [...(gantt?.activities ?? [])].sort(
        (a, b) => a.start_date.localeCompare(b.start_date) || a.end_date.localeCompare(b.end_date),
      ),
    [gantt],
  );
  const leaves = acts.filter((a) => !acts.some((c) => c.parent_id === a.id)); // ignore summary rows in totals
  const span = useMemo(() => {
    if (!acts.length) return { start: new Date(), end: new Date() };
    const s = acts.reduce((m, a) => (a.start_date < m ? a.start_date : m), acts[0]!.start_date);
    const e = acts.reduce((m, a) => (a.end_date > m ? a.end_date : m), acts[0]!.end_date);
    return { start: toDate(s), end: toDate(e) };
  }, [acts]);

  const weight = (a: Activity) => Math.max(1, a.duration_days || days(toDate(a.start_date), toDate(a.end_date)) || 1);
  const work = leaves.filter((a) => a.activity_type !== 'milestone');
  const totalW = work.reduce((s, a) => s + weight(a), 0);
  const overall = totalW ? work.reduce((s, a) => s + weight(a) * (Number(a.progress_pct) || 0), 0) / totalW : 0;
  // Where the work should be by today if every activity ran evenly between its dates.
  const planned = totalW
    ? work.reduce((s, a) => {
        const st = toDate(a.start_date);
        const en = toDate(a.end_date);
        const t = toDate(today);
        const f = t <= st ? 0 : t >= en ? 1 : days(st, t) / Math.max(1, days(st, en));
        return s + weight(a) * f * 100;
      }, 0) / totalW
    : 0;
  const elapsed = Math.min(100, Math.max(0, (days(span.start, toDate(today)) / Math.max(1, days(span.start, span.end))) * 100));
  const toDelivery = days(toDate(today), span.end);

  const states = leaves.map((a) => stateOf(a, today));
  const count = (s: State) => states.filter((x) => x === s).length;
  const in30 = iso(new Date(Date.now() + 30 * DAY));

  const shown = acts.filter((a) => {
    const st = stateOf(a, today);
    if (filter === 'now') return st === 'running' || st === 'should_start' || st === 'late';
    if (filter === 'late') return st === 'late' || st === 'should_start';
    if (filter === 'next') return st === 'upcoming' && a.start_date.slice(0, 10) <= in30;
    if (filter === 'done') return st === 'done';
    return true;
  });

  // Group by month of start date for the "all" view.
  const byMonth = useMemo(() => {
    const m = new Map<string, Activity[]>();
    for (const a of shown) {
      const k = a.start_date.slice(0, 7);
      m.set(k, [...(m.get(k) ?? []), a]);
    }
    return [...m.entries()];
  }, [shown]);

  const refresh = () => qc.invalidateQueries({ queryKey: ['vtl-gantt', scheduleId] });

  const FILTERS: [Filter, string, number | null][] = [
    ['now', tr('الآن', 'Now'), count('running') + count('should_start') + count('late')],
    ['late', tr('متأخر', 'Late'), count('late') + count('should_start')],
    ['next', tr('خلال 30 يوم', 'Next 30 days'), leaves.filter((a) => stateOf(a, today) === 'upcoming' && a.start_date.slice(0, 10) <= in30).length],
    ['done', tr('منجز', 'Done'), count('done')],
    ['all', tr('الكل', 'All'), null],
  ];

  return (
    <div className="mx-auto max-w-3xl space-y-3 p-3 sm:p-6" dir={dirOf()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold">{tr('الجدول الزمني', 'Project timeline')}</h1>
        <Link to="/phone-toolbar" className="text-xs text-oe-blue underline sm:hidden">
          {tr('أزرار الجوال العلوية', 'Phone top-bar buttons')}
        </Link>
        <select
          className="max-w-full rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          value={projectId}
          onChange={(e) => {
            const p = projects.find((x) => x.id === e.target.value);
            if (p) setActive(p.id, p.name);
            const next = new URLSearchParams(params);
            next.set('project', e.target.value);
            next.delete('schedule');
            setParams(next, { replace: true });
          }}
        >
          {!projectId && <option value="">{tr('اختر المشروع…', 'Choose a project…')}</option>}
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {schedules.length > 1 && (
        <div className="flex gap-2 overflow-x-auto">
          {schedules.map((s) => (
            <Button key={s.id} size="sm" variant={s.id === scheduleId ? 'primary' : 'ghost'} onClick={() => setParam('schedule', s.id)}>
              {s.name}
            </Button>
          ))}
        </div>
      )}

      {!projectId ? (
        <div className={box}>{tr('اختر المشروع.', 'Choose a project.')}</div>
      ) : loadingSchedules || (scheduleId && isLoading) ? (
        <div className={box}>{tr('جارٍ التحميل…', 'Loading…')}</div>
      ) : !scheduleId ? (
        <div className={box}>
          {tr('لا يوجد جدول زمني لهذا المشروع بعد.', 'This project has no schedule yet.')}{' '}
          <Link to="/schedule" className="text-oe-blue underline">
            {tr('أنشئه من الجدول الزمني 4D', 'Create one in 4D Schedule')}
          </Link>
        </div>
      ) : (
        <>
          <div className={`${box} space-y-3`}>
            <div className="text-sm text-content-secondary">{schedules.find((s) => s.id === scheduleId)?.name}</div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-surface-secondary p-2">
                <div className="text-xs text-content-tertiary">{tr('الإنجاز الفعلي', 'Actual progress')}</div>
                <div className="text-2xl font-bold text-oe-blue">{overall.toFixed(0)}%</div>
              </div>
              <div className="rounded-lg bg-surface-secondary p-2">
                <div className="text-xs text-content-tertiary">{tr('المخطط حتى اليوم', 'Planned by today')}</div>
                <div className="text-2xl font-bold">{planned.toFixed(0)}%</div>
              </div>
              <div className="rounded-lg bg-surface-secondary p-2">
                <div className="text-xs text-content-tertiary">{toDelivery >= 0 ? tr('باقي على التسليم', 'Days to handover') : tr('تجاوز التسليم', 'Days past handover')}</div>
                <div className="text-2xl font-bold">{Math.abs(toDelivery)}</div>
                <div className="text-xs text-content-tertiary">{tr('يوم', 'days')}</div>
              </div>
            </div>
            <div>
              <div className="mb-1 flex justify-between text-xs text-content-secondary">
                <span>{tr('البداية', 'Start')} {fmt(iso(span.start))}</span>
                <span>{tr('التسليم', 'Handover')} {fmt(iso(span.end))}</span>
              </div>
              <div className="relative h-4 overflow-hidden rounded-full bg-surface-secondary">
                <div className="absolute inset-y-0 h-full rounded-full bg-oe-blue" style={{ insetInlineStart: 0, width: `${overall}%` }} />
                <div className="absolute inset-y-0 w-0.5 bg-red-600" style={{ insetInlineStart: `${elapsed}%` }} />
              </div>
              <div className="mt-1 text-xs text-content-tertiary">
                {tr(`الأزرق: ما أُنجز من العمل. الخط الأحمر: اليوم (${elapsed.toFixed(0)}% من مدة المشروع مضت).`, `Blue: work done. Red line: today (${elapsed.toFixed(0)}% of the project time has passed).`)}
              </div>
            </div>
            <div
              className={`rounded-lg p-2 text-sm ${
                overall + 5 < planned ? 'bg-red-50 text-red-700' : overall > planned + 5 ? 'bg-green-50 text-green-700' : 'bg-blue-50 text-blue-800'
              }`}
            >
              {overall + 5 < planned
                ? tr(`المشروع متأخر عن الخطة بحوالي ${(planned - overall).toFixed(0)} نقطة.`, `Behind plan by about ${(planned - overall).toFixed(0)} points.`)
                : overall > planned + 5
                  ? tr(`المشروع متقدم على الخطة بحوالي ${(overall - planned).toFixed(0)} نقطة.`, `Ahead of plan by about ${(overall - planned).toFixed(0)} points.`)
                  : tr('المشروع ماشٍ حسب الخطة تقريباً.', 'Roughly on plan.')}
            </div>
            <Button size="sm" variant="secondary" onClick={() => setPrintIds(acts.map((a) => a.id))}>
              {tr('معاينة وطباعة الجدول (كله أو مهمة معينة)', 'Preview and print (all or one task)')}
            </Button>
            <div className="flex flex-wrap gap-2 text-xs">
              <Badge variant="success">{tr('منجز', 'Done')} {count('done')}</Badge>
              <Badge variant="blue">{tr('جارٍ', 'Running')} {count('running')}</Badge>
              <Badge variant="error">{tr('متأخر', 'Late')} {count('late') + count('should_start')}</Badge>
              <Badge variant="neutral">{tr('قادم', 'Upcoming')} {count('upcoming')}</Badge>
            </div>
          </div>

          {printIds && (
            <TimelinePrintPanel
              key={printIds.join(',')}
              project={projects.find((p) => p.id === projectId)?.name ?? ''}
              schedule={schedules.find((x) => x.id === scheduleId)?.name ?? ''}
              acts={acts}
              initial={printIds}
              onClose={() => setPrintIds(null)}
            />
          )}

          <div className="sticky top-0 z-10 -mx-3 flex gap-1 overflow-x-auto bg-surface-secondary/90 px-3 py-2 backdrop-blur sm:mx-0 sm:rounded-xl">
            {FILTERS.map(([k, label, n]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`whitespace-nowrap rounded-full px-4 py-2 text-sm ${
                  filter === k ? 'bg-oe-blue text-white' : 'border border-border-light bg-surface-primary'
                }`}
              >
                {label}
                {n !== null ? ` (${n})` : ''}
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <div className={box}>
              {filter === 'late'
                ? tr('لا يوجد شيء متأخر. ممتاز.', 'Nothing is late.')
                : filter === 'now'
                  ? tr('لا يوجد نشاط جارٍ اليوم.', 'Nothing is running today.')
                  : filter === 'next'
                    ? tr('لا شيء يبدأ خلال 30 يوماً.', 'Nothing starts in the next 30 days.')
                    : tr('لا يوجد.', 'Nothing here.')}
            </div>
          ) : filter === 'all' ? (
            byMonth.map(([m, list]) => (
              <div key={m} className="space-y-2">
                <div className="px-1 pt-2 text-sm font-bold text-content-secondary">
                  {monthsOf()[Number(m.slice(5, 7)) - 1]} {m.slice(0, 4)}
                </div>
                {list.map((a) => (
                  <ActivityCard
                    key={a.id}
                    a={a}
                    today={today}
                    span={span}
                    canEdit={canEdit}
                    open={openId === a.id}
                    onToggle={() => setOpenId(openId === a.id ? null : a.id)}
                    onSaved={refresh}
                    onPrint={() => setPrintIds([a.id])}
                  />
                ))}
              </div>
            ))
          ) : (
            <div className="space-y-2">
              {shown.map((a) => (
                <ActivityCard
                  key={a.id}
                  a={a}
                  today={today}
                  span={span}
                  canEdit={canEdit}
                  open={openId === a.id}
                  onToggle={() => setOpenId(openId === a.id ? null : a.id)}
                  onSaved={refresh}
                  onPrint={() => setPrintIds([a.id])}
                />
              ))}
            </div>
          )}

          <div className="pb-20 text-center">
            <Link to="/schedule" className="text-sm text-oe-blue underline">
              {tr('فتح الجدول الكامل (مخطط Gantt) للتعديل', 'Open the full schedule (Gantt) to edit')}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
