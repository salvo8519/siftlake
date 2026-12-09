import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import type { CollectorJobRecord, CollectorSourceRecord, ScheduleCalendarRecord } from '../../types/collector';

/**
 * Jobs, calendars and sources as loaded by the Jobs and Scheduler views.
 * Loads on mount and whenever refreshSignal changes; loadData reloads on demand
 * (after a save, a delete or a run).
 */
export function useJobsData(refreshSignal: number) {
  const { authFetch } = useAuth();
  const [jobs, setJobs] = useState<CollectorJobRecord[]>([]);
  const [calendars, setCalendars] = useState<ScheduleCalendarRecord[]>([]);
  const [sources, setSources] = useState<CollectorSourceRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [jobsRes, srcRes] = await Promise.all([authFetch('/api/jobs'), authFetch('/api/sources')]);
      if (jobsRes.ok) {
        const body = await jobsRes.json();
        setJobs(Array.isArray(body.jobs) ? (body.jobs as CollectorJobRecord[]) : []);
        setCalendars(Array.isArray(body.calendars) ? (body.calendars as ScheduleCalendarRecord[]) : []);
      }
      if (srcRes.ok) {
        const body = await srcRes.json();
        setSources(Array.isArray(body.sources) ? (body.sources as CollectorSourceRecord[]) : []);
      }
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadData();
  }, [loadData, refreshSignal]);

  return { jobs, setJobs, calendars, setCalendars, sources, setSources, loading, setLoading, loadData };
}
