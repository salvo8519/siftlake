import { Plus, Trash2 } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { CalendarRule, ScheduleCalendarKind, ScheduleCalendarRecord } from '../../types/collector';
import {
  buildItalyHolidaysPreset,
  describeCalendarRule,
  WEEKDAY_ORDER,
  WEEKDAY_SHORT_EN,
  WEEKDAY_SHORT_IT,
} from '../shared/scheduleHelpers';
import {
  Button,
  FormInput,
  FormSelect,
  formatCalendarKindLabel,
  RightDrawer,
  SCHEDULE_TIMEZONES,
  useToast,
} from '../ui';

interface CalendarEditorDrawerProps {
  open: boolean;
  editingCal: ScheduleCalendarRecord | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function CalendarEditorDrawer({ open, editingCal, onClose, onSaved }: CalendarEditorDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const isIt = locale === 'it';
  const dayNames = isIt ? WEEKDAY_SHORT_IT : WEEKDAY_SHORT_EN;

  const [cName, setCName] = useState('');
  const [cDesc, setCDesc] = useState('');
  const [cKind, setCKind] = useState<ScheduleCalendarKind>('holidays');
  const [cTimezone, setCTimezone] = useState('Europe/Rome');
  const [cRules, setCRules] = useState<CalendarRule[]>([]);
  const [cRuleType, setCRuleType] = useState<CalendarRule['type']>('date');
  const [cRuleDate, setCRuleDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cRuleStartDate, setCRuleStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [cRuleEndDate, setCRuleEndDate] = useState(() =>
    new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
  );
  const [cRuleWeekdays, setCRuleWeekdays] = useState<number[]>([0, 6]);
  const [cRuleStartTime, setCRuleStartTime] = useState('02:00');
  const [cRuleEndTime, setCRuleEndTime] = useState('04:00');
  const [cRuleReason, setCRuleReason] = useState('');
  const [savingCal, setSavingCal] = useState(false);
  const [calFormError, setCalFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingCal) {
      setCName(editingCal.name);
      setCDesc(editingCal.description);
      setCKind(editingCal.kind);
      setCTimezone(editingCal.timezone);
      setCRules(editingCal.rules);
    } else {
      setCName('');
      setCDesc('');
      setCKind('holidays');
      setCTimezone('Europe/Rome');
      setCRules([]);
    }
    setCRuleReason('');
    setCalFormError(null);
  }, [open, editingCal]);

  const handleAddCalendarRule = () => {
    const id = `rule_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const label = cRuleReason.trim() || undefined;
    let nextRule: CalendarRule | null = null;
    if (cRuleType === 'date' && cRuleDate) {
      nextRule = { id, type: 'date', date: cRuleDate, label };
    } else if (cRuleType === 'date_range' && cRuleStartDate && cRuleEndDate) {
      nextRule = {
        id,
        type: 'date_range',
        startDate: cRuleStartDate <= cRuleEndDate ? cRuleStartDate : cRuleEndDate,
        endDate: cRuleStartDate <= cRuleEndDate ? cRuleEndDate : cRuleStartDate,
        label,
      };
    } else if (cRuleType === 'weekday_block' && cRuleWeekdays.length > 0) {
      nextRule = { id, type: 'weekday_block', daysOfWeek: [...cRuleWeekdays], label };
    } else if (cRuleType === 'time_window' && cRuleStartTime && cRuleEndTime) {
      nextRule = {
        id,
        type: 'time_window',
        startTime: cRuleStartTime,
        endTime: cRuleEndTime,
        daysOfWeek: cRuleWeekdays.length > 0 ? [...cRuleWeekdays] : undefined,
        label,
      };
    }
    if (!nextRule) return;
    setCRules((prev) => [...prev, nextRule!]);
    setCRuleReason('');
  };

  const handleSaveCalendar = async (e: FormEvent) => {
    e.preventDefault();
    if (!cName.trim()) {
      setCalFormError(isIt ? 'Inserisci il nome del calendario.' : 'Enter a calendar name.');
      return;
    }
    setSavingCal(true);
    setCalFormError(null);
    try {
      const url = editingCal ? `/api/calendars/${encodeURIComponent(editingCal.id)}` : '/api/calendars';
      const method = editingCal ? 'PUT' : 'POST';
      const res = await authFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cName.trim(),
          description: cDesc.trim(),
          kind: cKind,
          timezone: cTimezone,
          rules: cRules,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCalFormError(body.error ?? `HTTP ${res.status}`);
        return;
      }
      pushToast(
        'success',
        editingCal
          ? isIt
            ? `Calendario '${cName.trim()}' aggiornato.`
            : `Calendar '${cName.trim()}' updated.`
          : isIt
            ? `Calendario '${cName.trim()}' creato.`
            : `Calendar '${cName.trim()}' created.`,
      );
      onClose();
      await onSaved();
    } finally {
      setSavingCal(false);
    }
  };

  return (
    <RightDrawer
      open={open}
      onClose={onClose}
      title={
        editingCal
          ? isIt
            ? 'Modifica Calendario Operativo'
            : 'Edit Operational Calendar'
          : isIt
            ? 'Nuovo Calendario Operativo'
            : 'New Operational Calendar'
      }
      subtitle={
        isIt
          ? 'Le regole configurate escludono le esecuzioni di tutti i job associati a questo calendario.'
          : 'Configured rules exclude scheduled runs for all jobs linked to this calendar.'
      }
      widthClass="max-w-2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="calendar-crud-form" variant="primary" loading={savingCal}>
            {savingCal ? t.common.saving : t.common.save}
          </Button>
        </>
      }
    >
      <form id="calendar-crud-form" onSubmit={(e) => void handleSaveCalendar(e)} className="space-y-4">
        {calFormError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {calFormError}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Nome calendario' : 'Calendar name'}
            </span>
            <FormInput
              type="text"
              required
              value={cName}
              onChange={(e) => setCName(e.target.value)}
              placeholder={isIt ? 'Chiusure Aziendali 2026' : 'Company Closures 2026'}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Tipologia' : 'Type'}
            </span>
            <FormSelect value={cKind} onChange={(e) => setCKind(e.target.value as ScheduleCalendarKind)}>
              <option value="holidays">{formatCalendarKindLabel('holidays', isIt)}</option>
              <option value="maintenance">{formatCalendarKindLabel('maintenance', isIt)}</option>
              <option value="business_hours">{formatCalendarKindLabel('business_hours', isIt)}</option>
              <option value="custom">{formatCalendarKindLabel('custom', isIt)}</option>
            </FormSelect>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Descrizione' : 'Description'}
            </span>
            <FormInput
              type="text"
              value={cDesc}
              onChange={(e) => setCDesc(e.target.value)}
              placeholder={isIt ? 'Esclude festivi e fermi programmati' : 'Excludes holidays and planned downtime'}
            />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              {isIt ? 'Fuso orario' : 'Timezone'}
            </span>
            <FormSelect value={cTimezone} onChange={(e) => setCTimezone(e.target.value)}>
              {SCHEDULE_TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </FormSelect>
          </label>
        </div>

        <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]/70 p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              {isIt ? 'Regole di esclusione' : 'Exclusion rules'} ({cRules.length})
            </span>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              onClick={() => {
                const year = new Date().getFullYear();
                const preset = buildItalyHolidaysPreset(year);
                setCRules((prev) => {
                  const existingDates = new Set(
                    prev
                      .filter((r): r is Extract<CalendarRule, { type: 'date' }> => r.type === 'date')
                      .map((r) => r.date),
                  );
                  return [...prev, ...preset.filter((p) => p.type === 'date' && !existingDates.has(p.date))];
                });
              }}
            >
              {isIt ? 'Carica Festività Italia' : 'Load Italy Holidays'}
            </Button>
          </div>

          {cRules.length > 0 && (
            <div className="max-h-48 overflow-y-auto divide-y divide-[#e9eef5] rounded-md border border-[#dde3ec] bg-white dark:divide-[#1e2836] dark:border-[#293545] dark:bg-[#161d26]">
              {cRules.map((rule) => (
                <div key={rule.id} className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px]">
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-slate-800 dark:text-slate-200">
                      {describeCalendarRule(rule, isIt)}
                    </span>
                    {rule.label && <span className="ml-2 text-slate-500 dark:text-slate-400">· {rule.label}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => setCRules((prev) => prev.filter((r) => r.id !== rule.id))}
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-2.5 space-y-2">
            <div className="grid gap-2 sm:grid-cols-3">
              <FormSelect value={cRuleType} onChange={(e) => setCRuleType(e.target.value as CalendarRule['type'])}>
                <option value="date">{isIt ? 'Data singola' : 'Single date'}</option>
                <option value="date_range">{isIt ? 'Intervallo date' : 'Date range'}</option>
                <option value="weekday_block">{isIt ? 'Giorni settimana' : 'Weekdays'}</option>
                <option value="time_window">{isIt ? 'Finestra blackout oraria' : 'Blackout window'}</option>
              </FormSelect>

              {cRuleType === 'date' && (
                <FormInput
                  type="date"
                  value={cRuleDate}
                  onChange={(e) => setCRuleDate(e.target.value)}
                  className="font-mono tabular-nums"
                />
              )}

              {cRuleType === 'date_range' && (
                <div className="flex items-center gap-1.5">
                  <FormInput
                    type="date"
                    value={cRuleStartDate}
                    onChange={(e) => setCRuleStartDate(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                  <FormInput
                    type="date"
                    value={cRuleEndDate}
                    onChange={(e) => setCRuleEndDate(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              )}

              {cRuleType === 'time_window' && (
                <div className="flex items-center gap-1.5">
                  <FormInput
                    type="time"
                    value={cRuleStartTime}
                    onChange={(e) => setCRuleStartTime(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                  <span className="text-[11px] text-slate-400">–</span>
                  <FormInput
                    type="time"
                    value={cRuleEndTime}
                    onChange={(e) => setCRuleEndTime(e.target.value)}
                    className="font-mono tabular-nums"
                  />
                </div>
              )}

              {cRuleType === 'weekday_block' && (
                <div className="flex flex-wrap items-center gap-1">
                  {WEEKDAY_ORDER.map((d) => {
                    const active = cRuleWeekdays.includes(d);
                    return (
                      <button
                        key={d}
                        type="button"
                        onClick={() =>
                          setCRuleWeekdays((prev) =>
                            prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
                          )
                        }
                        className={`rounded border px-1.5 py-0.5 text-[10px] ${
                          active
                            ? 'border-blue-600 bg-blue-50 text-blue-800 font-semibold dark:bg-blue-500/15 dark:text-blue-300'
                            : 'border-[#dde3ec] bg-white text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400'
                        }`}
                      >
                        {dayNames[d]}
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center gap-1.5">
                <FormInput
                  type="text"
                  value={cRuleReason}
                  onChange={(e) => setCRuleReason(e.target.value)}
                  placeholder={isIt ? 'Motivo (opzionale)' : 'Reason (optional)'}
                />
                <Button
                  type="button"
                  variant="secondary"
                  size="xs"
                  icon={<Plus className="h-3 w-3" />}
                  onClick={handleAddCalendarRule}
                >
                  {isIt ? 'Aggiungi' : 'Add'}
                </Button>
              </div>
            </div>

            {cRuleType === 'time_window' && (
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-1 text-[10px] text-slate-500 dark:text-slate-400">
                  {isIt ? 'Giorni finestra:' : 'Window days:'}
                </span>
                {WEEKDAY_ORDER.map((d) => {
                  const active = cRuleWeekdays.includes(d);
                  return (
                    <button
                      key={d}
                      type="button"
                      onClick={() =>
                        setCRuleWeekdays((prev) =>
                          prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
                        )
                      }
                      className={`rounded border px-1.5 py-0.5 text-[10px] ${
                        active
                          ? 'border-amber-500 bg-amber-50 text-amber-800 font-semibold dark:bg-amber-500/15 dark:text-amber-300'
                          : 'border-[#dde3ec] bg-white text-slate-500 dark:border-[#293545] dark:bg-[#0f141a] dark:text-slate-400'
                      }`}
                    >
                      {dayNames[d]}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </form>
    </RightDrawer>
  );
}
