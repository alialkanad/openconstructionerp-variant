// Variant - preview and print the timeline of chosen activities (one task, several, or all).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/shared/ui';
import { isAr, tr } from './i18n';

export interface PrintActivity {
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

const DAY = 86400000;
const AR_M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const d0 = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00`);
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmt = (s: string) => {
  const d = d0(s);
  return `${d.getDate()} ${(isAr() ? AR_M : EN_M)[d.getMonth()]} ${d.getFullYear()}`;
};
const esc = (s: string | null | undefined) =>
  (s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);
const pct = (a: PrintActivity) => Math.max(0, Math.min(100, Number(a.progress_pct) || 0));

function state(a: PrintActivity, today: string): [string, string] {
  const p = pct(a);
  if (p >= 100 || a.status === 'completed') return [tr('منجز', 'Done'), '#16a34a'];
  if (a.end_date.slice(0, 10) < today) return [tr('متأخر', 'Late'), '#dc2626'];
  if (a.start_date.slice(0, 10) <= today) return p > 0 ? [tr('جارٍ', 'In progress'), '#2563eb'] : [tr('كان يجب أن يبدأ', 'Should have started'), '#d97706'];
  return [tr('قادم', 'Upcoming'), '#6b7280'];
}

/** The whole printable page: header, Gantt bars to scale, then the detail table. */
export function buildTimelineHtml(opts: {
  project: string;
  schedule: string;
  title: string;
  acts: PrintActivity[];
  forPrint: boolean;
}): string {
  const { project, schedule, title, acts, forPrint } = opts;
  const ar = isAr();
  const today = iso(new Date());
  const start = acts.reduce((m, a) => (a.start_date < m ? a.start_date : m), acts[0]?.start_date ?? today).slice(0, 10);
  const end = acts.reduce((m, a) => (a.end_date > m ? a.end_date : m), acts[0]?.end_date ?? today).slice(0, 10);
  const s0 = d0(start).getTime();
  const span = Math.max(1, (d0(end).getTime() - s0) / DAY + 1);
  const pos = (s: string) => ((d0(s).getTime() - s0) / DAY / span) * 100;
  const wid = (a: PrintActivity) => Math.max(0.8, (((d0(a.end_date).getTime() - d0(a.start_date).getTime()) / DAY + 1) / span) * 100);

  // Month ticks.
  const ticks: { at: number; label: string }[] = [];
  const t = d0(start);
  t.setDate(1);
  const months = Math.max(1, span / 30.4);
  const step = months > 24 ? 3 : months > 12 ? 2 : 1; // fewer labels on long schedules
  let i = 0;
  while (t.getTime() <= d0(end).getTime()) {
    const at = Math.max(0, ((t.getTime() - s0) / DAY / span) * 100);
    const prev = ticks.length ? ticks[ticks.length - 1]!.at : -100;
    const first = ticks.length === 0;
    if (i % step === 0 && at - prev >= 6) {
      ticks.push({ at, label: `${(ar ? AR_M : EN_M)[t.getMonth()]}${t.getMonth() === 0 || first ? ' ' + t.getFullYear() : ''}` });
    }
    i += 1;
    t.setMonth(t.getMonth() + 1);
  }
  const todayAt = today >= start && today <= end ? pos(today) : null;

  const work = acts.filter((a) => a.activity_type !== 'milestone');
  const w = (a: PrintActivity) => Math.max(1, a.duration_days || 1);
  const tw = work.reduce((s, a) => s + w(a), 0) || 1;
  const overall = work.reduce((s, a) => s + w(a) * pct(a), 0) / tw;
  const planned =
    work.reduce((s, a) => {
      const st = d0(a.start_date).getTime();
      const en = d0(a.end_date).getTime();
      const now = d0(today).getTime();
      const f = now <= st ? 0 : now >= en ? 1 : (now - st) / Math.max(DAY, en - st);
      return s + w(a) * f * 100;
    }, 0) / tw;

  const rows = acts
    .map((a) => {
      const [, col] = state(a, today);
      const ms = a.activity_type === 'milestone';
      const bar = ms
        ? `<div class="ms" style="inset-inline-start:calc(${pos(a.start_date)}% - 6px);background:${col}"></div>`
        : `<div class="bar" style="inset-inline-start:${pos(a.start_date)}%;width:${wid(a)}%;border-color:${col}"><div class="fill" style="width:${pct(a)}%;background:${col}"></div></div>`;
      return `<tr><td class="nm"><b>${esc(a.wbs_code)}</b> ${esc(a.name)}</td><td class="tl">${ticks.map((k) => `<span class="grid" style="inset-inline-start:${k.at}%"></span>`).join('')}${todayAt !== null ? `<span class="today" style="inset-inline-start:${todayAt}%"></span>` : ''}${bar}</td></tr>`;
    })
    .join('');

  const detail = acts
    .map((a) => {
      const [lab, col] = state(a, today);
      const late = a.end_date.slice(0, 10) < today && pct(a) < 100 ? Math.round((d0(today).getTime() - d0(a.end_date).getTime()) / DAY) : 0;
      return `<tr><td>${esc(a.wbs_code)}</td><td>${esc(a.name)}</td><td>${fmt(a.start_date)}</td><td>${fmt(a.end_date)}</td><td>${a.activity_type === 'milestone' ? '—' : a.duration_days || ''}</td><td>${pct(a)}%</td><td style="color:${col};font-weight:600">${lab}${late ? ` (${late} ${tr('يوم', 'days')})` : ''}</td><td>${esc(a.assignee_name || a.assignee_text || '')}</td></tr>`;
    })
    .join('');

  return `<!doctype html><html dir="${ar ? 'rtl' : 'ltr'}" lang="${ar ? 'ar' : 'en'}"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>
@page{size:A4 landscape;margin:12mm}
body{font-family:Tahoma,Arial,sans-serif;color:#111;margin:${forPrint ? '0' : '12px'};font-size:12px}
h1{font-size:18px;margin:0}
.meta{display:flex;flex-wrap:wrap;gap:16px;margin:6px 0 10px;color:#444}
.kpi{display:flex;gap:10px;margin-bottom:10px}
.kpi div{border:1px solid #ddd;border-radius:6px;padding:6px 10px}
.kpi b{font-size:16px;display:block}
table{width:100%;border-collapse:collapse}
.g td{border-bottom:1px solid #eee;padding:3px 4px;vertical-align:middle}
.g .nm{width:30%;font-size:11px}
.g .tl{position:relative;height:22px}
.g thead td{border-bottom:1px solid #999;height:18px;position:relative;font-size:10px;color:#555}
.lbl{position:absolute;top:2px;white-space:nowrap}
.grid{position:absolute;top:0;bottom:0;border-inline-start:1px dashed #e5e5e5}
.today{position:absolute;top:-2px;bottom:-2px;border-inline-start:2px solid #dc2626}
.bar{position:absolute;top:5px;height:12px;border:1.5px solid;border-radius:3px;background:#f3f4f6;overflow:hidden;box-sizing:border-box}
.fill{height:100%;opacity:.85}
.ms{position:absolute;top:5px;width:12px;height:12px;transform:rotate(45deg)}
.d{margin-top:14px;font-size:11px}
.d th,.d td{border:1px solid #bbb;padding:4px 5px;text-align:start}
.d th{background:#f2f2f2}
.legend{margin-top:6px;color:#555;font-size:10px}
.sig{display:flex;justify-content:space-between;margin-top:36px}
.sig div{width:28%;border-top:1px solid #333;padding-top:5px;text-align:center}
tr{page-break-inside:avoid}
</style></head><body>
<h1>${esc(title)}</h1>
<div class="meta"><span>${tr('المشروع:', 'Project:')} <b>${esc(project)}</b></span><span>${tr('الجدول:', 'Schedule:')} ${esc(schedule)}</span><span>${tr('الفترة:', 'Period:')} ${fmt(start)} ${ar ? '←' : '→'} ${fmt(end)}</span><span>${tr('تاريخ الطباعة:', 'Printed:')} ${fmt(today)}</span></div>
<div class="kpi"><div>${tr('الإنجاز الفعلي', 'Actual progress')}<b>${overall.toFixed(0)}%</b></div><div>${tr('المخطط حتى اليوم', 'Planned by today')}<b>${planned.toFixed(0)}%</b></div><div>${tr('عدد الأنشطة', 'Activities')}<b>${acts.length}</b></div><div>${tr('المدة', 'Duration')}<b>${Math.round(span)} ${tr('يوم', 'days')}</b></div></div>
<table class="g"><thead><tr><td class="nm"></td><td class="tl">${ticks.map((k) => `<span class="lbl" style="inset-inline-start:${k.at}%">${k.label}</span>`).join('')}</td></tr></thead><tbody>${rows}</tbody></table>
<div class="legend">${tr('الشريط: المدة المخططة، والجزء الملوّن: ما أُنجز. الخط الأحمر: اليوم. الأخضر منجز، الأزرق جارٍ، الأحمر متأخر، البرتقالي كان يجب أن يبدأ، الرمادي قادم.', 'Bar: planned duration; coloured part: work done. Red line: today. Green done, blue in progress, red late, orange should have started, grey upcoming.')}</div>
<table class="d"><thead><tr><th>#</th><th>${tr('النشاط', 'Activity')}</th><th>${tr('البداية', 'Start')}</th><th>${tr('النهاية', 'Finish')}</th><th>${tr('المدة (يوم)', 'Days')}</th><th>${tr('الإنجاز', 'Progress')}</th><th>${tr('الحالة', 'Status')}</th><th>${tr('المسؤول', 'Responsible')}</th></tr></thead><tbody>${detail}</tbody></table>
<div class="sig"><div>${tr('المشرف', 'Site supervisor')}</div><div>${tr('المهندس', 'Engineer')}</div><div>${tr('المدير', 'Manager')}</div></div>
${forPrint ? '<script>window.onload=()=>setTimeout(()=>window.print(),300)</script>' : ''}
</body></html>`;
}

/** Choose activities, see the preview, print. */
export function TimelinePrintPanel({
  project,
  schedule,
  acts,
  initial,
  onClose,
}: {
  project: string;
  schedule: string;
  acts: PrintActivity[];
  initial: string[];
  onClose: () => void;
}) {
  const [sel, setSel] = useState<Set<string>>(() => new Set(initial));
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const [q, setQ] = useState('');
  const children = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const a of acts) if (a.parent_id) m.set(a.parent_id, [...(m.get(a.parent_id) ?? []), a.id]);
    return m;
  }, [acts]);
  const withKids = (id: string, out: Set<string>) => {
    out.add(id);
    for (const c of children.get(id) ?? []) withKids(c, out);
  };
  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      const group = new Set<string>();
      withKids(id, group);
      const on = !n.has(id);
      for (const g of group) {
        if (on) n.add(g);
        else n.delete(g);
      }
      return n;
    });
  const chosen = acts.filter((a) => sel.has(a.id));
  const title =
    chosen.length === 1
      ? `${tr('الجدول الزمني لمهمة', 'Timeline of')}: ${chosen[0]!.name}`
      : chosen.length === acts.length
        ? `${tr('الجدول الزمني للمشروع', 'Project timeline')}`
        : `${tr('الجدول الزمني', 'Timeline')} — ${chosen.length} ${tr('أنشطة مختارة', 'selected activities')}`;
  const html = chosen.length ? buildTimelineHtml({ project, schedule, title, acts: chosen, forPrint: false }) : '';
  const list = acts.filter((a) => !q.trim() || `${a.wbs_code} ${a.name}`.toLowerCase().includes(q.trim().toLowerCase()));

  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(buildTimelineHtml({ project, schedule, title, acts: chosen, forPrint: true }));
    w.document.close();
  };

  return (
    <div ref={ref} className="scroll-mt-16 space-y-3 rounded-xl border border-oe-blue bg-surface-primary p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold">{tr('معاينة وطباعة الجدول الزمني', 'Preview and print the timeline')}</div>
        <Button size="sm" variant="ghost" onClick={onClose}>
          {tr('إغلاق', 'Close')}
        </Button>
      </div>
      <div className="text-xs text-content-tertiary">
        {tr('اختر المهمة أو المهام التي تريدها، ثم اطبع. اختيار نشاط رئيسي يختار ما تحته.', 'Pick the task or tasks you want, then print. Picking a main activity picks everything under it.')}
      </div>
      <div className="flex flex-wrap gap-2">
        <input
          className="min-w-0 flex-1 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm"
          placeholder={tr('ابحث عن مهمة…', 'Search a task…')}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Button size="sm" variant="ghost" onClick={() => setSel(new Set(acts.map((a) => a.id)))}>
          {tr('الكل', 'All')}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>
          {tr('لا شيء', 'None')}
        </Button>
      </div>
      <div className="max-h-56 space-y-1 overflow-y-auto rounded-lg border border-border-light p-2">
        {list.map((a) => (
          <label key={a.id} className="flex items-center gap-2 text-sm" style={{ paddingInlineStart: a.parent_id ? 16 : 0 }}>
            <input type="checkbox" checked={sel.has(a.id)} onChange={() => toggle(a.id)} />
            <span className="text-content-tertiary">{a.wbs_code}</span>
            <span className="flex-1">{a.name}</span>
            <span className="whitespace-nowrap text-xs text-content-tertiary">{pct(a)}%</span>
          </label>
        ))}
      </div>
      {chosen.length === 0 ? (
        <div className="text-sm text-content-tertiary">{tr('اختر مهمة واحدة على الأقل.', 'Pick at least one task.')}</div>
      ) : (
        <>
          <div className="overflow-x-auto rounded-lg border border-border-light bg-white">
            <iframe title="preview" srcDoc={html} className="block h-[420px] w-full min-w-[720px] border-0" />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={print}>{tr('طباعة / حفظ PDF', 'Print / save as PDF')}</Button>
            <span className="self-center text-xs text-content-tertiary">
              {tr('على الجوال اختر «حفظ كملف PDF» من نافذة الطباعة لترسله.', 'On a phone, choose "Save as PDF" in the print window to share it.')}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
