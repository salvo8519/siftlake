export type ScheduleFrequency = 'minutes' | 'hours' | 'daily' | 'weekly' | 'monthly';
export type ScheduleCalendarKind = 'holidays' | 'maintenance' | 'business_hours' | 'custom';

export type CalendarRule =
  | { id: string; type: 'date'; date: string; label?: string }
  | { id: string; type: 'date_range'; startDate: string; endDate: string; label?: string }
  | { id: string; type: 'weekday_block'; daysOfWeek: number[]; label?: string }
  | { id: string; type: 'time_window'; startTime: string; endTime: string; daysOfWeek?: number[]; label?: string };

export interface ScheduleCalendarRecord {
  id: string;
  tenantId: string;
  name: string;
  description: string;
  kind: ScheduleCalendarKind;
  timezone: string;
  rules: CalendarRule[];
  isDefault: boolean;
  linkedJobsCount: number;
  createdAt: string;
  updatedAt: string;
}

export type JobScheduleException =
  | { id: string; type: 'exclude_date'; date: string; reason?: string }
  | { id: string; type: 'exclude_range'; startDate: string; endDate: string; reason?: string }
  | { id: string; type: 'blackout_window'; startTime: string; endTime: string; daysOfWeek?: number[]; reason?: string }
  | { id: string; type: 'include_date'; date: string; time: string; reason?: string };

export interface JobScheduleConfig {
  mode: 'visual' | 'cron';
  timezone: string;
  frequency: ScheduleFrequency;
  interval: number;
  hour: number;
  minute: number;
  daysOfWeek: number[];
  dayOfMonth: number;
  calendarIds: string[];
  exceptions: JobScheduleException[];
}

export interface SchedulePreviewRun {
  runAt: string;
  localLabel: string;
  source: 'cron' | 'extra_exception';
  note?: string;
}

export interface ScheduleSkippedRun {
  runAt: string;
  localLabel: string;
  reason: string;
  calendarName?: string;
}

export interface ScheduleEvaluationResult {
  valid: boolean;
  cronExpression: string;
  timezone: string;
  summaryIt: string;
  summaryEn: string;
  nextRunAt: string | null;
  upcomingRuns: SchedulePreviewRun[];
  skippedRuns: ScheduleSkippedRun[];
}

export interface SchedulerSourceSchedule {
  sourceId: string;
  sourceName: string;
  schedule: string;
  enabled: boolean;
  validCron: boolean;
  nextRunAt: string | null;
}

export interface SchedulerStatusSnapshot {
  enabled: boolean;
  lastTickAt: string | null;
  totalScheduledRuns: number;
  activeSourcesCount: number;
  nextScheduledSource: {
    sourceId: string;
    sourceName: string;
    schedule: string;
    nextRunAt: string;
  } | null;
  schedules: SchedulerSourceSchedule[];
}
