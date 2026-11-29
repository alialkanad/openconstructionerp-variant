// Variant monthly payroll - frontend module manifest.
import { lazy } from 'react';
import { CalendarCheck, CalendarRange, Smartphone } from 'lucide-react';
import type { ModuleManifest } from '../_types';
import './mobile-fixes.css';
import './phoneToolbar';

const VariantPayrollModule = lazy(() => import('./VariantPayrollModule'));
const ProjectTimeline = lazy(() => import('./ProjectTimeline'));
const PhoneToolbarPage = lazy(() => import('./PhoneToolbarPage'));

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
      path: '/phone-toolbar',
      title: 'أزرار الجوال',
      component: PhoneToolbarPage,
    },
  ],
  navItems: [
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
      'nav.variant_phone_toolbar': 'أزرار الجوال العلوية',
      'variant_payroll.title': 'الرواتب الشهرية',
      'variant_payroll.desc': 'حضور العمال اليومي، الرواتب الشهرية وعمال اليومية، مع تذكير المشرف واعتماد المهندس.',
      'variant_payroll.notify.attendance_title': 'تذكير: سجّل حضور العمال - {{project}}',
      'variant_payroll.notify.attendance_body': 'لم يُرسل كشف حضور يوم {{date}} لمشروع {{project}} بعد. افتح الرواتب الشهرية وسجّل الحضور والغياب.',
      'variant_payroll.notify.attendance_late_body': 'كشف حضور يوم {{date}} لمشروع {{project}} ما زال ناقصاً. سجّله الآن.',
      'variant_payroll.notify.sheet_submitted_title': 'كشف حضور بانتظار اعتمادك - {{project}}',
      'variant_payroll.notify.sheet_submitted_body': 'أرسل المشرف كشف حضور يوم {{date}} لمشروع {{project}}. راجعه واعتمده.',
    },
    en: {
      'nav.variant_payroll': 'Monthly payroll',
      'nav.variant_timeline': 'Project timeline',
      'nav.variant_phone_toolbar': 'Phone top-bar buttons',
      'variant_payroll.title': 'Monthly payroll',
      'variant_payroll.desc': 'Daily site attendance, monthly salaries and day labour, with foreman reminders and engineer approval.',
      'variant_payroll.notify.attendance_title': 'Reminder: record attendance - {{project}}',
      'variant_payroll.notify.attendance_body': 'The attendance sheet for {{date}} on {{project}} has not been sent yet.',
      'variant_payroll.notify.attendance_late_body': 'The attendance sheet for {{date}} on {{project}} is still missing.',
      'variant_payroll.notify.sheet_submitted_title': 'Attendance sheet awaiting your approval - {{project}}',
      'variant_payroll.notify.sheet_submitted_body': 'The foreman sent the attendance sheet for {{date}} on {{project}}.',
    },
  },
};
