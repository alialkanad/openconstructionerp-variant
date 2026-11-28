// Variant monthly payroll - API client and types.
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from '@/shared/lib/api';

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

export const api = {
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

export const TYPE_LABEL: Record<WorkerType, string> = {
  monthly_fixed: 'شهري ثابت',
  monthly_attendance: 'شهري بالحضور',
  daily: 'عامل يومية',
};

export const STATUS_LABEL: Record<LineStatus, string> = {
  present: 'حاضر',
  absent: 'غائب',
  half: 'نصف يوم',
  paid_leave: 'إجازة مدفوعة',
};

export const SHEET_STATUS_LABEL: Record<string, string> = {
  draft: 'مسودة',
  submitted: 'بانتظار الاعتماد',
  approved: 'معتمد',
};

export const DAY_NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
