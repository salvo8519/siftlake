import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../../auth/AuthContext';
import { useI18n } from '../../../i18n/I18nContext';
import type {
  JobScheduleConfig,
  JobScheduleException,
  ScheduleEvaluationResult,
  ScheduleFrequency,
} from '../../../types/collector';
import {
  clientVisualConfigToCron,
  createClientDefaultScheduleConfig,
  formatTimeInput,
  type VisualScheduleBuilderProps,
  WEEKDAY_SHORT_EN,
  WEEKDAY_SHORT_IT,
} from './shared';

export function useVisualScheduleBuilder({
  cronExpression,
  scheduleConfig,
  calendars,
  onChange,
  onManageCalendars,
}: VisualScheduleBuilderProps) {
  const { authFetch } = useAuth();
  const { locale } = useI18n();
  const isIt = locale === 'it';
  const dayNames = isIt ? WEEKDAY_SHORT_IT : WEEKDAY_SHORT_EN;

  const [preview, setPreview] = useState<ScheduleEvaluationResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  // Inline local exception composer state
  const [exType, setExType] = useState<JobScheduleException['type']>('exclude_date');
  const [exDate, setExDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exStartDate, setExStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [exEndDate, setExEndDate] = useState(() => new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10));
  const [exTime, setExTime] = useState('09:00');
  const [exStartTime, setExStartTime] = useState('02:00');
  const [exEndTime, setExEndTime] = useState('04:00');
  const [exWeekdays, setExWeekdays] = useState<number[]>([0]);
  const [exReason, setExReason] = useState('');

  const updateConfig = (patch: Partial<JobScheduleConfig>) => {
    const nextConfig: JobScheduleConfig = { ...scheduleConfig, ...patch };
    const nextCron = nextConfig.mode === 'visual' ? clientVisualConfigToCron(nextConfig) : cronExpression;
    onChange(nextCron, nextConfig);
  };

  const switchMode = (targetMode: 'visual' | 'cron') => {
    if (targetMode === scheduleConfig.mode) return;
    if (targetMode === 'visual') {
      const parsed = createClientDefaultScheduleConfig(cronExpression);
      const merged: JobScheduleConfig = {
        ...parsed,
        mode: 'visual',
        timezone: scheduleConfig.timezone,
        calendarIds: scheduleConfig.calendarIds,
        exceptions: scheduleConfig.exceptions,
      };
      onChange(clientVisualConfigToCron(merged), merged);
    } else {
      onChange(cronExpression, { ...scheduleConfig, mode: 'cron' });
    }
  };

  const toggleWeekday = (day: number) => {
    const current = scheduleConfig.daysOfWeek || [];
    const exists = current.includes(day);
    const next = exists
      ? current.length > 1
        ? current.filter((d) => d !== day)
        : current
      : [...current, day].sort((a, b) => a - b);
    updateConfig({ daysOfWeek: next });
  };

  const toggleCalendar = (calId: string) => {
    const exists = scheduleConfig.calendarIds.includes(calId);
    const next = exists
      ? scheduleConfig.calendarIds.filter((id) => id !== calId)
      : [...scheduleConfig.calendarIds, calId];
    updateConfig({ calendarIds: next });
  };

  const handleAddException = () => {
    const id = `ex_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    let item: JobScheduleException | null = null;
    const reason = exReason.trim() || undefined;

    if (exType === 'exclude_date' && exDate) {
      item = { id, type: 'exclude_date', date: exDate, reason };
    } else if (exType === 'exclude_range' && exStartDate && exEndDate) {
      item = {
        id,
        type: 'exclude_range',
        startDate: exStartDate <= exEndDate ? exStartDate : exEndDate,
        endDate: exStartDate <= exEndDate ? exEndDate : exStartDate,
        reason,
      };
    } else if (exType === 'blackout_window' && exStartTime && exEndTime) {
      item = {
        id,
        type: 'blackout_window',
        startTime: exStartTime,
        endTime: exEndTime,
        daysOfWeek: exWeekdays.length > 0 ? [...exWeekdays] : undefined,
        reason,
      };
    } else if (exType === 'include_date' && exDate && exTime) {
      item = { id, type: 'include_date', date: exDate, time: exTime, reason };
    }

    if (!item) return;
    updateConfig({ exceptions: [...scheduleConfig.exceptions, item] });
    setExReason('');
  };

  const handleRemoveException = (id: string) => {
    updateConfig({ exceptions: scheduleConfig.exceptions.filter((e) => e.id !== id) });
  };

  // Debounced live preview from backend evaluator
  const previewPayloadKey = useMemo(
    () => JSON.stringify({ cronExpression, scheduleConfig }),
    [cronExpression, scheduleConfig],
  );

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setPreviewLoading(true);
      authFetch('/api/schedule/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cronExpression,
          scheduleConfig,
          count: 5,
        }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (!cancelled && data) {
            setPreview(data as ScheduleEvaluationResult);
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authFetch, cronExpression, scheduleConfig, previewPayloadKey]);

  const frequencies: Array<{ id: ScheduleFrequency; labelIt: string; labelEn: string }> = [
    { id: 'minutes', labelIt: 'Ogni N min', labelEn: 'Every N min' },
    { id: 'hours', labelIt: 'Ogni N ore', labelEn: 'Every N hrs' },
    { id: 'daily', labelIt: 'Giornaliero', labelEn: 'Daily' },
    { id: 'weekly', labelIt: 'Settimanale', labelEn: 'Weekly' },
    { id: 'monthly', labelIt: 'Mensile', labelEn: 'Monthly' },
  ];

  const describeException = (ex: JobScheduleException): string => {
    if (ex.type === 'exclude_date') {
      return `${isIt ? 'Escludi data' : 'Skip date'} ${ex.date}`;
    }
    if (ex.type === 'exclude_range') {
      return `${isIt ? 'Escludi intervallo' : 'Skip range'} ${ex.startDate} → ${ex.endDate}`;
    }
    if (ex.type === 'blackout_window') {
      const daysLabel =
        ex.daysOfWeek && ex.daysOfWeek.length > 0 ? ` (${ex.daysOfWeek.map((d) => dayNames[d]).join(', ')})` : '';
      return `Blackout ${ex.startTime}–${ex.endTime}${daysLabel}`;
    }
    return `${isIt ? 'Run extra' : 'Extra run'} ${ex.date} ${ex.time}`;
  };

  const formattedTime = formatTimeInput(scheduleConfig.hour, scheduleConfig.minute);

  return {
    authFetch,
    locale,
    isIt,
    dayNames,
    preview,
    setPreview,
    previewLoading,
    setPreviewLoading,
    exType,
    setExType,
    exDate,
    setExDate,
    exStartDate,
    setExStartDate,
    exEndDate,
    setExEndDate,
    exTime,
    setExTime,
    exStartTime,
    setExStartTime,
    exEndTime,
    setExEndTime,
    exWeekdays,
    setExWeekdays,
    exReason,
    setExReason,
    updateConfig,
    switchMode,
    toggleWeekday,
    toggleCalendar,
    handleAddException,
    handleRemoveException,
    previewPayloadKey,
    frequencies,
    describeException,
    formattedTime,
    cronExpression,
    scheduleConfig,
    calendars,
    onChange,
    onManageCalendars,
  };
}

export type UseVisualScheduleBuilderModel = ReturnType<typeof useVisualScheduleBuilder>;
