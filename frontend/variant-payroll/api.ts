// Variant monthly payroll - API client and types.
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '@/shared/lib/api';
import { isAr, tr } from './i18n';

const BASE = '/v1/variant-payroll';

export type WorkerType = 'monthly_fixed' | 'monthly_attendance' | 'daily';
export type LineStatus = 'present' | 'absent' | 'half' | 'paid_leave';

export interface Settings {
  project_id: string;
  saved: boolean;
  foreman_user_id: string | null;
  approver_user_id: string | null;
  reminder_enabled: boolean;
  reminder_time: string;
  morning_reminder_time: string;
  timezone: string;
  day_divisor: number;
  weekend_days: string;
  currency_code: string;
  cnss_employee_rate: string;
  cnss_employer_rate: string;
  leave_days_per_month: string;
}

export interface Worker {
  id: string;
  name: string;
  contact_id: string | null;
  phone: string | null;
  trade: string | null;
  worker_type: WorkerType;
  monthly_salary: string;
  daily_rate: string;
  cnss_enabled: boolean;
  project_id: string | null;
  active: boolean;
  start_date: string | null;
  end_date: string | null;
  notes: string | null;
  leave_opening: string;
  created_at: string;
}

export interface WorkerInput {
  name: string;
  worker_type: WorkerType;
  monthly_salary?: string;
  daily_rate?: string;
  phone?: string | null;
  trade?: string | null;
  cnss_enabled?: boolean;
  start_date?: string | null;
  notes?: string | null;
  leave_opening?: string;
}

export interface SheetLine {
  worker_id: string;
  worker_name: string;
  worker_type: WorkerType;
  trade: string | null;
  status: LineStatus;
  day_wage: string;
  paid_amount: string;
  notes: string | null;
  recorded: boolean;
}

export interface Sheet {
  project_id: string;
  work_date: string;
  is_working_day: boolean;
  saved: boolean;
  status: 'draft' | 'submitted' | 'approved';
  notes: string | null;
  submitted_by_name: string | null;
  submitted_at: string | null;
  approved_by_name: string | null;
  approved_at: string | null;
  lines: SheetLine[];
  present: string;
  absent: number;
  day_wages: string;
  paid_total: string;
  can_edit: boolean;
  can_approve: boolean;
}

export interface SheetSummary {
  work_date: string;
  status: string;
  present: string;
  absent: number;
  day_wages: string;
  paid_total: string;
}

export interface WorkerMonth {
  worker_id: string;
  worker_name: string;
  worker_type: WorkerType;
  monthly_salary: string;
  daily_rate: string;
  expected_days: number;
  present_days: string;
  half_days: number;
  absent_days: number;
  paid_leave_days: number;
  unrecorded_days: number;
  absence_deduction: string;
  day_wages: string;
  earned: string;
  cash_paid: string;
  full_period: boolean;
}

export interface MonthData {
  project_id: string;
  month: string;
  working_days: number;
  day_divisor: number;
  missing_sheets: string[];
  workers: WorkerMonth[];
  total_earned: string;
  total_cash_paid: string;
}

export interface Pending {
  project_id: string;
  project_name: string;
  missing_dates: string[];
  awaiting_approval: string[];
}

export interface UserOption {
  id: string;
  full_name: string;
  email: string;
  role: string;
}

export interface Assignment {
  id: string;
  project_id: string;
  project_name: string;
  from_date: string;
  to_date: string | null;
  note: string | null;
}

export interface Template {
  id: string;
  name: string;
  worker_type: WorkerType;
  trade: string | null;
  monthly_salary: string;
  daily_rate: string;
  cnss_enabled: boolean;
  sort_order: number;
  active: boolean;
}

export type TemplateInput = Omit<Template, 'id'>;

export interface Advance {
  id: string;
  worker_id: string;
  worker_name: string;
  advance_date: string;
  amount: string;
  kind: 'advance' | 'expense' | 'carry' | 'credit' | 'refund';
  note: string | null;
  payrun_id: string | null;
  apply_month?: string | null;
  created_at: string;
}

export interface Adjustment {
  id: string;
  worker_id: string;
  worker_name: string;
  month: string;
  kind: 'bonus' | 'allowance' | 'deduction';
  amount: string;
  note: string | null;
}

export interface PayLine {
  worker_id: string;
  worker_name: string;
  worker_type: WorkerType;
  days_present: string;
  days_absent: number;
  absence_deduction: string;
  earned: string;
  bonus: string;
  allowance: string;
  deduction: string;
  gross: string;
  cnss_employee: string;
  cnss_employer: string;
  net_pay: string;
  cash_paid: string;
  advances: string;
  due: string;
  carry_over: string;
  loan_installment: string;
  invoice_id: string | null;
  paid: boolean;
  paid_date: string | null;
}

export interface Payroll {
  project_id: string;
  project_name: string;
  month: string;
  status: 'preview' | 'approved' | 'paid';
  approved_by_name: string | null;
  approved_at: string | null;
  missing_sheets: string[];
  lines: PayLine[];
  totals: Record<string, string>;
  can_approve: boolean;
  can_pay: boolean;
  cnss_employee_rate: string;
  cnss_employer_rate: string;
  currency_code: string;
}

export type TaskStatus = 'open' | 'in_progress' | 'completed' | 'closed' | 'cancelled';
export type ClaimStatus = 'submitted' | 'approved' | 'rejected' | 'paid';

export interface Claim {
  id: string;
  seq: number;
  claim_date: string;
  quantity: string;
  amount: string;
  note: string | null;
  status: ClaimStatus;
  submitted_by_name: string;
  approved_by_name: string;
  approved_at: string | null;
  reject_reason: string | null;
  invoice_id: string | null;
  invoice_number: string | null;
  paid_amount: string;
  paid_date: string | null;
}

export interface Task {
  id: string;
  project_id: string;
  seq: number;
  code: string;
  title: string;
  description: string | null;
  worker_id: string | null;
  assignee_name: string;
  assignee_phone: string | null;
  boq_position_id: string | null;
  boq_label: string | null;
  unit: string;
  quantity: string;
  unit_rate: string;
  total: string;
  start_date: string | null;
  due_date: string | null;
  status: TaskStatus;
  notes: string | null;
  created_at: string;
  done_qty: string;
  pending_qty: string;
  approved_amount: string;
  paid_amount: string;
  unpaid_amount: string;
  claims: Claim[];
}

export interface TaskList {
  tasks: Task[];
  totals: Record<string, string>;
  can_approve: boolean;
  can_pay: boolean;
}

export interface TaskInput {
  title: string;
  description?: string | null;
  worker_id?: string | null;
  assignee_name?: string | null;
  assignee_phone?: string | null;
  boq_position_id?: string | null;
  boq_label?: string | null;
  unit: string;
  quantity: string;
  unit_rate: string;
  start_date?: string | null;
  due_date?: string | null;
  notes?: string | null;
}

export interface BoqItem {
  id: string;
  ordinal: string;
  description: string;
  unit: string;
  quantity: string;
  boq_name: string;
}

/** A label map that answers in the current app language each time it is read. */
function labels<K extends string>(m: Record<K, [string, string]>): Record<K, string> {
  return new Proxy({} as Record<K, string>, {
    get: (_t, k: string) => {
      const v = (m as Record<string, [string, string]>)[k];
      return v ? tr(v[0], v[1]) : undefined;
    },
    has: (_t, k: string) => k in m,
    ownKeys: () => Object.keys(m),
    getOwnPropertyDescriptor: (_t, k: string) =>
      k in m ? { enumerable: true, configurable: true, value: tr(...(m as Record<string, [string, string]>)[k]!) } : undefined,
  });
}

export const TASK_STATUS_LABEL: Record<TaskStatus, string> = labels({
  open: ['لم تبدأ', 'Not started'],
  in_progress: ['قيد التنفيذ', 'In progress'],
  completed: ['مُنجزة', 'Done'],
  closed: ['مُغلقة', 'Closed'],
  cancelled: ['ملغاة', 'Cancelled'],
});

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, string> = labels({
  submitted: ['بانتظار اعتماد المهندس', 'Waiting for the engineer'],
  approved: ['معتمدة - لم تُصرف', 'Approved - not paid'],
  rejected: ['مرفوضة', 'Rejected'],
  paid: ['مصروفة', 'Paid'],
});

export interface Loan {
  id: string;
  worker_id: string;
  worker_name: string;
  project_id: string;
  loan_date: string;
  amount: string;
  installment: string;
  start_month: string;
  note: string | null;
  repaid: string;
  remaining: string;
  months_left: number;
  repayments: { month: string; amount: string }[];
  created_at: string;
}

export interface LeaveRow {
  worker_id: string;
  worker_name: string;
  worker_type: WorkerType;
  since: string | null;
  months_worked: number;
  earned: string;
  opening: string;
  taken: string;
  balance: string;
}

export interface LaborMonth {
  month: string;
  status: string;
  workers: number;
  gross: number;
  cnss_employer: number;
  net: number;
  tasks: number;
  total: number;
  advances_given: number;
  loans_given: number;
  salaries_unpaid: number;
}

export interface LaborWorker {
  worker_id: string;
  name: string;
  type: string;
  months: number;
  days: number;
  absent: number;
  gross: number;
  net: number;
  advances: number;
  loan_installments: number;
  tasks: number;
  total: number;
}

export interface LaborTotals {
  gross: number;
  cnss_employer: number;
  tasks: number;
  total: number;
  advances_given: number;
  loans_given: number;
  salaries_unpaid: number;
  tasks_unpaid: number;
  loans_open: number;
}

export interface LaborReport {
  project_id: string;
  project_name: string;
  from: string;
  to: string;
  months: LaborMonth[];
  workers: LaborWorker[];
  totals: LaborTotals;
  budget: number;
  labor_budget: number;
  share_of_budget: number | null;
  share_of_labor_budget: number | null;
}

export type LaborOverviewRow = Pick<
  LaborReport,
  'project_id' | 'project_name' | 'totals' | 'budget' | 'labor_budget' | 'share_of_budget' | 'share_of_labor_budget'
>;

const TEXT_KEYS = new Set(['month', 'status', 'name', 'type', 'worker_id', 'project_id', 'project_name', 'from', 'to']);

/** The server sends money as text ("1500.00"); turn report figures into numbers for arithmetic. */
function numify(v: unknown, key = ''): unknown {
  if (Array.isArray(v)) return v.map((x) => numify(x));
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, numify(x, k)]));
  }
  if (typeof v === 'string' && !TEXT_KEYS.has(key) && /^-?\d+(\.\d+)?$/.test(v)) return Number(v);
  return v;
}

/** Opens WhatsApp with a ready message; the phone is turned into international form for Djibouti (+253). */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  let digits = (phone ?? '').replace(/[^0-9]/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits && digits.length <= 8) digits = `253${digits}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

/** CSV that Excel opens with Arabic intact (UTF-8 BOM). */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = '\ufeff' + rows.map((r) => r.map(esc).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export interface CustodyItem {
  id: string;
  item_date: string;
  kind: 'worker' | 'expense' | 'return' | 'payback' | 'carry' | 'to_salary' | 'from_salary';
  amount: string;
  worker_id: string | null;
  worker_name: string;
  advance_id: string | null;
  category: string | null;
  note: string | null;
  closing: boolean;
  created_at: string;
}

export interface Custody {
  id: string;
  seq: number;
  project_id: string;
  worker_id: string;
  worker_name: string;
  worker_phone: string | null;
  issue_date: string;
  amount: string;
  purpose: string | null;
  status: 'open' | 'closed';
  closed_date: string | null;
  close_mode: string | null;
  carried_from_id: string | null;
  spent: string;
  returned: string;
  balance: string;
  age_days: number;
  items: CustodyItem[];
  created_at: string;
}

export type CustodyItemInput = {
  item_date: string;
  kind: 'worker' | 'expense' | 'return';
  amount: string;
  worker_id?: string | null;
  category?: string | null;
  note?: string | null;
};

export type CustodyCloseMode = 'return' | 'carry' | 'advance' | 'cash' | 'salary' | 'none';

export interface WorkerProfile {
  worker: Worker;
  project_name: string;
  assignments: Assignment[];
  months: { month: string; project_id: string; project_name: string; status: Payroll['status']; line: PayLine }[];
  attendance: { date: string; project_name: string; sheet_status: string; status: LineStatus; paid_amount: string; notes: string | null }[];
  advances: (Advance & { project_name: string })[];
  adjustments: (Adjustment & { project_name: string })[];
  loans: Loan[];
  custody: Custody[];
  tasks: Task[];
  leave: LeaveRow | null;
  summary: {
    earned_total: string;
    owed: string;
    float_held: string;
    loans_left: string;
    open_tasks: number;
    leave_balance: string | null;
  };
}

export interface ProjectHub {
  project: { id: string; name: string; description: string; status: string; currency: string };
  month: string;
  workers: {
    id: string;
    name: string;
    trade: string | null;
    phone: string | null;
    worker_type: WorkerType;
    salary: string;
    days_present: string;
    earned: string;
    due: string;
    float_held: string;
  }[];
  payroll: { status: Payroll['status']; gross: string; net: string; due: string; missing_sheets: string[] };
  custody: { open: number; outstanding: string; old: { id: string; seq: number; holder: string; days: number; balance: string }[] };
  tasks: { open: number; total: number; pending_claims: number; unpaid: string };
  money: {
    expenses?: string;
    expenses_paid?: string;
    by_category?: { category: string; amount: string }[];
    sales_count?: number;
    sales?: string;
    received?: string;
    to_collect?: string;
    budget?: string;
    budget_used_pct?: string | null;
  };
  schedule: {
    activities: number;
    progress: number;
    done: number;
    running: { name: string; progress: number; end: string }[];
    late: { name: string; progress: number; end: string }[];
    late_count: number;
    next: { name: string; start: string }[];
    start: string;
    end: string;
  } | null;
  alerts: (
    | { kind: 'missing_sheets'; count: number; last: string }
    | { kind: 'sheets_waiting'; count: number; first: string }
    | { kind: 'claims_waiting'; count: number }
    | { kind: 'old_float'; holder: string; days: number; balance: string; seq: number }
    | { kind: 'late_activities'; count: number }
    | { kind: 'payroll_unpaid'; month: string }
  )[];
}

export const api = {
  projectHub: (pid: string) => apiGet<ProjectHub>(`${BASE}/projects/${pid}/hub`),
  workerProfile: (wid: string) => apiGet<WorkerProfile>(`${BASE}/workers/${wid}/profile`),
  custody: (pid: string, workerId?: string) =>
    apiGet<Custody[]>(`${BASE}/projects/${pid}/custody${workerId ? `?worker_id=${workerId}` : ''}`),
  createCustody: (pid: string, body: { worker_id: string; issue_date: string; amount: string; purpose?: string | null }) =>
    apiPost<Custody>(`${BASE}/projects/${pid}/custody`, body),
  deleteCustody: (pid: string, id: string) => apiDelete<void>(`${BASE}/projects/${pid}/custody/${id}`),
  addCustodyItem: (pid: string, id: string, body: CustodyItemInput) =>
    apiPost<Custody>(`${BASE}/projects/${pid}/custody/${id}/items`, body),
  deleteCustodyItem: (pid: string, id: string, itemId: string) =>
    apiDelete<void>(`${BASE}/projects/${pid}/custody/${id}/items/${itemId}`),
  closeCustody: (pid: string, id: string, body: { close_date: string; mode: CustodyCloseMode }) =>
    apiPost<Custody>(`${BASE}/projects/${pid}/custody/${id}/close`, body),
  reopenCustody: (pid: string, id: string) => apiPost<Custody>(`${BASE}/projects/${pid}/custody/${id}/reopen`, {}),
  loans: (pid: string) => apiGet<Loan[]>(`${BASE}/projects/${pid}/loans`),
  createLoan: (
    pid: string,
    body: { worker_id: string; loan_date: string; amount: string; installment: string; start_month: string; note?: string | null },
  ) => apiPost<Loan>(`${BASE}/projects/${pid}/loans`, body),
  deleteLoan: (pid: string, id: string) => apiDelete<void>(`${BASE}/projects/${pid}/loans/${id}`),
  leave: (pid: string) => apiGet<LeaveRow[]>(`${BASE}/projects/${pid}/leave`),
  laborCost: (pid: string, start: string, end: string) =>
    apiGet<unknown>(`${BASE}/projects/${pid}/labor-cost?start=${start}&end=${end}`).then((r) => numify(r) as LaborReport),
  laborOverview: (start: string, end: string) =>
    apiGet<unknown>(`${BASE}/labor-cost/overview?start=${start}&end=${end}`).then((r) => numify(r) as LaborOverviewRow[]),
  tasks: (pid: string) => apiGet<TaskList>(`${BASE}/projects/${pid}/tasks`),
  createTask: (pid: string, body: TaskInput) => apiPost<Task>(`${BASE}/projects/${pid}/tasks`, body),
  updateTask: (pid: string, tid: string, body: Partial<TaskInput> & { status?: 'open' | 'closed' | 'cancelled' }) =>
    apiPatch<Task>(`${BASE}/projects/${pid}/tasks/${tid}`, body),
  deleteTask: (pid: string, tid: string) => apiDelete<void>(`${BASE}/projects/${pid}/tasks/${tid}`),
  addClaim: (pid: string, tid: string, body: { claim_date: string; quantity?: string | null; complete?: boolean; note?: string | null }) =>
    apiPost<Task>(`${BASE}/projects/${pid}/tasks/${tid}/claims`, body),
  deleteClaim: (pid: string, tid: string, cid: string) => apiDelete<Task>(`${BASE}/projects/${pid}/tasks/${tid}/claims/${cid}`),
  decideClaim: (pid: string, tid: string, cid: string, body: { approve: boolean; reason?: string | null }) =>
    apiPost<Task>(`${BASE}/projects/${pid}/tasks/${tid}/claims/${cid}/decide`, body),
  payClaim: (pid: string, tid: string, cid: string, body: { payment_date: string; amount?: string | null }) =>
    apiPost<Task>(`${BASE}/projects/${pid}/tasks/${tid}/claims/${cid}/pay`, body),
  boqItems: (pid: string, q: string) =>
    apiGet<BoqItem[]>(`${BASE}/projects/${pid}/boq-items${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  advances: (pid: string, month: string) => apiGet<Advance[]>(`${BASE}/projects/${pid}/advances?month=${month}`),
  addAdvance: (
    pid: string,
    body: { worker_id: string; advance_date: string; amount: string; kind: 'advance' | 'expense' | 'credit'; note?: string | null },
  ) => apiPost<Advance>(`${BASE}/projects/${pid}/advances`, body),
  deleteAdvance: (pid: string, id: string) => apiDelete<void>(`${BASE}/projects/${pid}/advances/${id}`),
  adjustments: (pid: string, month: string) =>
    apiGet<Adjustment[]>(`${BASE}/projects/${pid}/adjustments?month=${month}`),
  addAdjustment: (
    pid: string,
    body: { worker_id: string; month: string; kind: 'bonus' | 'allowance' | 'deduction'; amount: string; note?: string | null },
  ) => apiPost<Adjustment>(`${BASE}/projects/${pid}/adjustments`, body),
  deleteAdjustment: (pid: string, id: string) => apiDelete<void>(`${BASE}/projects/${pid}/adjustments/${id}`),
  payroll: (pid: string, month: string) => apiGet<Payroll>(`${BASE}/projects/${pid}/payroll/${month}`),
  approvePayroll: (pid: string, month: string) => apiPost<Payroll>(`${BASE}/projects/${pid}/payroll/${month}/approve`),
  payPayroll: (pid: string, month: string, body: { payment_date: string; worker_ids?: string[] | null }) =>
    apiPost<Payroll>(`${BASE}/projects/${pid}/payroll/${month}/pay`, body),
  reopenPayroll: (pid: string, month: string) => apiPost<Payroll>(`${BASE}/projects/${pid}/payroll/${month}/reopen`),
  templates: (includeInactive = false) => apiGet<Template[]>(`${BASE}/templates?include_inactive=${includeInactive}`),
  createTemplate: (body: TemplateInput) => apiPost<Template>(`${BASE}/templates`, body),
  updateTemplate: (id: string, body: TemplateInput) => apiPut<Template>(`${BASE}/templates/${id}`, body),
  deleteTemplate: (id: string) => apiDelete<void>(`${BASE}/templates/${id}`),
  settings: (pid: string) => apiGet<Settings>(`${BASE}/projects/${pid}/settings`),
  saveSettings: (pid: string, body: Partial<Settings>) => apiPut<Settings>(`${BASE}/projects/${pid}/settings`, body),
  userOptions: () => apiGet<UserOption[]>(`${BASE}/user-options`),
  workers: (pid: string, includeInactive = false) =>
    apiGet<Worker[]>(`${BASE}/projects/${pid}/workers?include_inactive=${includeInactive}`),
  createWorker: (pid: string, body: WorkerInput) => apiPost<Worker>(`${BASE}/projects/${pid}/workers`, body),
  updateWorker: (wid: string, body: Partial<WorkerInput> & { active?: boolean; end_date?: string | null }) =>
    apiPatch<Worker>(`${BASE}/workers/${wid}`, body),
  transfer: (wid: string, body: { to_project_id: string; transfer_date: string; note?: string }) =>
    apiPost<Worker>(`${BASE}/workers/${wid}/transfer`, body),
  assignments: (wid: string) => apiGet<Assignment[]>(`${BASE}/workers/${wid}/assignments`),
  sheet: (pid: string, day: string) => apiGet<Sheet>(`${BASE}/projects/${pid}/sheets/${day}`),
  saveSheet: (
    pid: string,
    day: string,
    body: {
      lines: { worker_id: string; status: LineStatus; day_wage: string; paid_amount: string; notes?: string | null }[];
      notes?: string | null;
      submit: boolean;
    },
  ) => apiPut<Sheet>(`${BASE}/projects/${pid}/sheets/${day}`, body),
  approve: (pid: string, day: string) => apiPost<Sheet>(`${BASE}/projects/${pid}/sheets/${day}/approve`),
  reopen: (pid: string, day: string) => apiPost<Sheet>(`${BASE}/projects/${pid}/sheets/${day}/reopen`),
  sheets: (pid: string, start: string, end: string) =>
    apiGet<SheetSummary[]>(`${BASE}/projects/${pid}/sheets?start=${start}&end=${end}`),
  month: (pid: string, month: string) => apiGet<MonthData>(`${BASE}/projects/${pid}/month/${month}`),
  pending: () => apiGet<Pending[]>(`${BASE}/me/pending`),
};

/** Local calendar date as YYYY-MM-DD (not UTC). */
export function isoDay(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function fmtMoney(v: string | number | null | undefined): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

/** What the worker is owed (+) or owes (−) after advances, before the month is paid. */
export function lineBalance(l: { due: string; carry_over: string }): number {
  return Number(l.due) - Number(l.carry_over);
}

const AR_MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthName(ym: string): string {
  const [y, m] = ym.split('-');
  return `${(isAr() ? AR_MONTHS : EN_MONTHS)[Number(m) - 1] ?? m} ${y}`;
}

export const TYPE_LABEL: Record<WorkerType, string> = labels({
  monthly_fixed: ['شهري ثابت', 'Monthly fixed'],
  monthly_attendance: ['شهري بالحضور', 'Monthly by attendance'],
  daily: ['عامل يومية', 'Day labourer'],
});

export const STATUS_LABEL: Record<LineStatus, string> = labels({
  present: ['حاضر', 'Present'],
  absent: ['غائب', 'Absent'],
  half: ['نصف يوم', 'Half day'],
  paid_leave: ['إجازة مدفوعة', 'Paid leave'],
});

export const SHEET_STATUS_LABEL: Record<string, string> = labels({
  draft: ['مسودة', 'Draft'],
  submitted: ['بانتظار الاعتماد', 'Waiting for approval'],
  approved: ['معتمد', 'Approved'],
});

const AR_DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Day name in the current app language (0 = Sunday). */
export function dayName(i: number): string {
  return (isAr() ? AR_DAYS : EN_DAYS)[i] ?? '';
}

export const ADVANCE_KIND_LABEL: Record<string, string> = labels({
  advance: ['سلفة', 'Advance'],
  expense: ['مصروف على حسابه', 'Expense on his account'],
  carry: ['مرحّل من الشهر السابق', 'Carried from last month'],
  credit: ['دفعه عن الشركة', 'Paid for the company'],
  refund: ['مستحق له من عهدة', 'Owed to him from a float'],
});

export const ADJ_KIND_LABEL: Record<string, string> = labels({
  bonus: ['مكافأة / إضافي', 'Bonus / extra'],
  allowance: ['بدل', 'Allowance'],
  deduction: ['خصم', 'Deduction'],
});

export const PAYROLL_STATUS_LABEL: Record<string, string> = labels({
  preview: ['معاينة (لم يُعتمد)', 'Preview (not approved)'],
  approved: ['معتمد - بانتظار الصرف', 'Approved - waiting for payment'],
  paid: ['مصروف', 'Paid'],
});

export const CUSTODY_ITEM_LABEL: Record<string, string> = labels({
  worker: ['دفع لعامل', 'Paid to a worker'],
  expense: ['شراء / مصروف', 'Purchase / expense'],
  return: ['إرجاع نقد', 'Cash returned'],
  payback: ['دُفع له الفرق نقداً', 'Difference paid to him in cash'],
  carry: ['نُقل لعهدة جديدة', 'Carried to a new float'],
  to_salary: ['سلفة على راتبه', 'Advance on his salary'],
  from_salary: ['أُضيف لحسابه في الرواتب', 'Credited in payroll'],
});

export const CUSTODY_CATEGORIES: [string, string][] = [
  ['مواد بناء', 'Building materials'],
  ['نقل ومواصلات', 'Transport'],
  ['وجبات وضيافة', 'Meals'],
  ['إيجار معدات', 'Equipment hire'],
  ['وقود', 'Fuel'],
  ['مصروفات عامة', 'General expenses'],
];
