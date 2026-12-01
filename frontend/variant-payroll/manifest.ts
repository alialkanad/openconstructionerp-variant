// Variant monthly payroll - frontend module manifest.
import { lazy } from 'react';
import { CalendarCheck, CalendarRange, LayoutGrid, Smartphone } from 'lucide-react';
import type { ModuleManifest } from '../_types';
import './mobile-fixes.css';
import './phoneToolbar';
import './projectHubButton';
import './googleLabel';

const VariantPayrollModule = lazy(() => import('./VariantPayrollModule'));
const ProjectTimeline = lazy(() => import('./ProjectTimeline'));
const PhoneToolbarPage = lazy(() => import('./PhoneToolbarPage'));
const WorkerProfile = lazy(() => import('./WorkerProfile'));
const ProjectHub = lazy(() => import('./ProjectHub'));
const MailSettings = lazy(() => import('./MailSettings'));

export const manifest: ModuleManifest = {
  id: 'variant-payroll',
  name: 'variant_payroll.title',
  description: 'variant_payroll.desc',
  version: '0.1.0',
  icon: CalendarCheck,
  category: 'tools',
  defaultEnabled: true,
  routes: [
    {
      path: '/monthly-payroll',
      title: 'الرواتب الشهرية',
      component: VariantPayrollModule,
    },
    {
      path: '/project-timeline',
      title: 'الجدول الزمني',
      component: ProjectTimeline,
    },
    {
      path: '/mail-settings',
      title: 'إعدادات البريد',
      component: MailSettings,
    },
    {
      path: '/project-hub',
      title: 'لوحة المشروع',
      component: ProjectHub,
    },
    {
      path: '/worker-profile',
      title: 'ملف العامل',
      component: WorkerProfile,
    },
    {
      path: '/phone-toolbar',
      title: 'أزرار الجوال',
      component: PhoneToolbarPage,
    },
  ],
  navItems: [
    {
      labelKey: 'nav.variant_project_hub',
      to: '/project-hub',
      icon: LayoutGrid,
      group: 'grp_overview',
    },
    {
      labelKey: 'nav.variant_payroll',
      to: '/monthly-payroll',
      icon: CalendarCheck,
      group: 'grp_finance',
    },
    {
      labelKey: 'nav.variant_timeline',
      to: '/project-timeline',
      icon: CalendarRange,
      group: 'grp_overview',
    },
    {
      labelKey: 'nav.variant_phone_toolbar',
      to: '/phone-toolbar',
      icon: Smartphone,
      group: 'grp_overview',
    },
  ],
  translations: {
    ar: {
      'nav.variant_payroll': 'الرواتب الشهرية',
      'nav.variant_timeline': 'الجدول الزمني للمشاريع',
      'nav.variant_project_hub': 'لوحة المشروع',
      'nav.variant_phone_toolbar': 'أزرار الجوال العلوية',
      'variant_payroll.title': 'الرواتب الشهرية',
      'variant_payroll.desc': 'حضور العمال اليومي، الرواتب الشهرية وعمال اليومية، مع تذكير المشرف واعتماد المهندس.',
      'variant_payroll.notify.attendance_title': 'تذكير: سجّل حضور العمال - {{project}}',
      'variant_payroll.notify.attendance_body': 'لم يُرسل كشف حضور يوم {{date}} لمشروع {{project}} بعد. افتح الرواتب الشهرية وسجّل الحضور والغياب.',
      'variant_payroll.notify.attendance_late_body': 'كشف حضور يوم {{date}} لمشروع {{project}} ما زال ناقصاً. سجّله الآن.',
      'variant_payroll.notify.sheet_submitted_title': 'كشف حضور بانتظار اعتمادك - {{project}}',
      'variant_payroll.notify.sheet_submitted_body': 'أرسل المشرف كشف حضور يوم {{date}} لمشروع {{project}}. راجعه واعتمده.',
      'variant_payroll.notify.task_new_title': 'مهمة جديدة بالقطعة - {{project}}',
      'variant_payroll.notify.task_new_body': 'أُضيفت مهمة "{{task}}" ينفّذها {{who}}. سجّل الإنجاز عند انتهاء العمل.',
      'variant_payroll.notify.claim_title': 'إنجاز مهمة بانتظار اعتمادك - {{project}}',
      'variant_payroll.notify.claim_body': 'سجّل المشرف إنجاز {{qty}} في مهمة "{{task}}" ({{who}}) بمبلغ {{amount}}. راجعه واعتمده.',
      'variant_payroll.notify.claim_approved_title': 'اعتُمد إنجاز مهمة - {{project}}',
      'variant_payroll.notify.claim_approved_body': 'اعتمد المهندس دفعة مهمة "{{task}}" بمبلغ {{amount}}.',
      'variant_payroll.notify.claim_rejected_title': 'رُفض إنجاز مهمة - {{project}}',
      'variant_payroll.notify.claim_rejected_body': 'رفض المهندس الإنجاز المسجّل في مهمة "{{task}}". السبب: {{reason}}',
    },
    en: {
      'nav.variant_payroll': 'Monthly payroll',
      'nav.variant_timeline': 'Project timeline',
      'nav.variant_project_hub': 'Project page',
      'nav.variant_phone_toolbar': 'Phone top-bar buttons',
      'variant_payroll.title': 'Monthly payroll',
      'variant_payroll.desc': 'Daily site attendance, monthly salaries and day labour, with foreman reminders and engineer approval.',
      'variant_payroll.notify.attendance_title': 'Reminder: record attendance - {{project}}',
      'variant_payroll.notify.attendance_body': 'The attendance sheet for {{date}} on {{project}} has not been sent yet.',
      'variant_payroll.notify.attendance_late_body': 'The attendance sheet for {{date}} on {{project}} is still missing.',
      'variant_payroll.notify.sheet_submitted_title': 'Attendance sheet awaiting your approval - {{project}}',
      'variant_payroll.notify.sheet_submitted_body': 'The foreman sent the attendance sheet for {{date}} on {{project}}.',
      'variant_payroll.notify.task_new_title': 'New piece-rate task - {{project}}',
      'variant_payroll.notify.task_new_body': 'Task "{{task}}" was added for {{who}}. Report the work when it is done.',
      'variant_payroll.notify.claim_title': 'Task work waiting for your approval - {{project}}',
      'variant_payroll.notify.claim_body': 'The foreman reported {{qty}} on task "{{task}}" ({{who}}) for {{amount}}. Review and approve it.',
      'variant_payroll.notify.claim_approved_title': 'Task work approved - {{project}}',
      'variant_payroll.notify.claim_approved_body': 'The engineer approved a claim on task "{{task}}" for {{amount}}.',
      'variant_payroll.notify.claim_rejected_title': 'Task work rejected - {{project}}',
      'variant_payroll.notify.claim_rejected_body': 'The engineer rejected the work reported on task "{{task}}". Reason: {{reason}}',
    },
  },
};
