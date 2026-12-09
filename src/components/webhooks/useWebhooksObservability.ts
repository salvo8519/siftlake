import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import { useEventStream } from '../../realtime/EventStreamContext';
import type {
  MetricsSummaryResponse,
  PaginatedWebhookDeliveriesResponse,
  WebhookDeliveryRecord,
  WebhookEventType,
  WebhookRecord,
} from '../../types/collector';
import { usePagination, useToast } from '../ui';

export function useWebhooksObservability() {
  const { authFetch, hasPermission } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();
  const { eventTick } = useEventStream();
  const canManage = hasPermission('connections:manage');
  const dateFmt = locale === 'it' ? 'it-IT' : 'en-US';

  const [metrics, setMetrics] = useState<MetricsSummaryResponse | null>(null);
  const [webhooks, setWebhooks] = useState<WebhookRecord[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRecord[]>([]);
  const [deliveriesTotal, setDeliveriesTotal] = useState(0);
  const [delivPage, setDelivPage] = useState(1);
  const [delivPageSize, setDelivPageSize] = useState(10);
  const [loading, setLoading] = useState(true);
  const [copiedProm, setCopiedProm] = useState(false);

  // Drawer create/edit state
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<WebhookRecord | null>(null);
  const [formName, setFormName] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formSecret, setFormSecret] = useState('');
  const [formEvents, setFormEvents] = useState<WebhookEventType[]>(['pipeline.failed', 'pipeline.partial']);
  const [formEnabled, setFormEnabled] = useState(true);
  const [saving, setSaving] = useState(false);

  // Delete & test state
  const [deleteTarget, setDeleteTarget] = useState<WebhookRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [testingId, setTestingId] = useState<string | null>(null);

  // Read-only Detail Inspector Drawers
  const [inspectingHook, setInspectingHook] = useState<WebhookRecord | null>(null);
  const [inspectingDelivery, setInspectingDelivery] = useState<WebhookDeliveryRecord | null>(null);

  const hooksPag = usePagination(webhooks, 10);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [mRes, wRes, dRes] = await Promise.all([
        authFetch('/api/metrics/summary'),
        authFetch('/api/webhooks'),
        authFetch(`/api/webhooks/deliveries?page=${delivPage}&pageSize=${delivPageSize}`),
      ]);
      if (mRes.ok) {
        setMetrics((await mRes.json()) as MetricsSummaryResponse);
      }
      if (wRes.ok) {
        const wBody = await wRes.json();
        setWebhooks(Array.isArray(wBody.webhooks) ? wBody.webhooks : []);
      }
      if (dRes.ok) {
        const dBody = (await dRes.json()) as PaginatedWebhookDeliveriesResponse;
        setDeliveries(dBody.items ?? []);
        setDeliveriesTotal(dBody.total ?? 0);
      }
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to load observability data.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, delivPage, delivPageSize, pushToast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll, eventTick]);

  const openCreateDrawer = () => {
    setEditing(null);
    setFormName('');
    setFormUrl('');
    setFormSecret('');
    setFormEvents(['pipeline.failed', 'pipeline.partial', 'quarantine.threshold']);
    setFormEnabled(true);
    setDrawerOpen(true);
  };

  const openEditDrawer = (hook: WebhookRecord) => {
    setEditing(hook);
    setFormName(hook.name);
    setFormUrl(hook.url);
    setFormSecret('');
    setFormEvents(hook.events);
    setFormEnabled(hook.enabled);
    setDrawerOpen(true);
  };

  const toggleEvent = (ev: WebhookEventType) => {
    setFormEvents((prev) => (prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]));
  };

  const handleSaveWebhook = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage || !formName.trim() || !formUrl.trim() || formEvents.length === 0) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        name: formName.trim(),
        url: formUrl.trim(),
        events: formEvents,
        enabled: formEnabled,
      };
      if (formSecret.trim()) {
        payload.secret = formSecret.trim();
      }
      const res = await authFetch(editing ? `/api/webhooks/${editing.id}` : '/api/webhooks', {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error ?? `HTTP ${res.status}`);
      }
      pushToast(
        'success',
        editing
          ? locale === 'it'
            ? `Webhook "${formName.trim()}" aggiornato.`
            : `Webhook "${formName.trim()}" updated.`
          : locale === 'it'
            ? `Webhook "${formName.trim()}" registrato.`
            : `Webhook "${formName.trim()}" created.`,
      );
      setDrawerOpen(false);
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to save webhook.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (hook: WebhookRecord) => {
    if (!canManage) return;
    try {
      const res = await authFetch(`/api/webhooks/${hook.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enabled: !hook.enabled }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      pushToast(
        'info',
        !hook.enabled
          ? locale === 'it'
            ? `Webhook "${hook.name}" attivato.`
            : `Webhook "${hook.name}" enabled.`
          : locale === 'it'
            ? `Webhook "${hook.name}" in pausa.`
            : `Webhook "${hook.name}" paused.`,
      );
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to update webhook.');
    }
  };

  const handleSendTest = async (hook: WebhookRecord) => {
    if (!canManage) return;
    setTestingId(hook.id);
    try {
      const res = await authFetch(`/api/webhooks/${hook.id}/test`, { method: 'POST' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      const delivery = body.delivery as WebhookDeliveryRecord | undefined;
      pushToast(
        delivery?.status === 'DELIVERED' ? 'success' : 'info',
        delivery
          ? `${hook.name}: ${delivery.status}${delivery.httpStatus ? ` (HTTP ${delivery.httpStatus})` : ''} · ${delivery.latencyMs} ms`
          : locale === 'it'
            ? 'Invio test registrato.'
            : 'Test delivery recorded.',
      );
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Webhook test failed.');
    } finally {
      setTestingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !canManage) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/webhooks/${deleteTarget.id}`, { method: 'DELETE' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      pushToast(
        'success',
        locale === 'it' ? `Webhook "${deleteTarget.name}" eliminato.` : `Webhook "${deleteTarget.name}" deleted.`,
      );
      setDeleteTarget(null);
      await loadAll();
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Failed to delete webhook.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyPromUrl = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
    const url = `${origin}${metrics?.prometheusPath ?? '/metrics'}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedProm(true);
      pushToast('info', locale === 'it' ? 'Endpoint Prometheus copiato.' : 'Prometheus URL copied.');
      window.setTimeout(() => setCopiedProm(false), 1800);
    } catch {
      setCopiedProm(false);
    }
  };

  const obs = metrics?.observability;
  const auditCheck = metrics?.auditIntegrity;

  return {
    authFetch,
    hasPermission,
    locale,
    t,
    pushToast,
    eventTick,
    canManage,
    dateFmt,
    metrics,
    setMetrics,
    webhooks,
    setWebhooks,
    deliveries,
    setDeliveries,
    deliveriesTotal,
    setDeliveriesTotal,
    delivPage,
    setDelivPage,
    delivPageSize,
    setDelivPageSize,
    loading,
    setLoading,
    copiedProm,
    setCopiedProm,
    drawerOpen,
    setDrawerOpen,
    editing,
    setEditing,
    formName,
    setFormName,
    formUrl,
    setFormUrl,
    formSecret,
    setFormSecret,
    formEvents,
    setFormEvents,
    formEnabled,
    setFormEnabled,
    saving,
    setSaving,
    deleteTarget,
    setDeleteTarget,
    deleting,
    setDeleting,
    testingId,
    setTestingId,
    inspectingHook,
    setInspectingHook,
    inspectingDelivery,
    setInspectingDelivery,
    hooksPag,
    loadAll,
    openCreateDrawer,
    openEditDrawer,
    toggleEvent,
    handleSaveWebhook,
    handleToggleEnabled,
    handleSendTest,
    handleConfirmDelete,
    handleCopyPromUrl,
    obs,
    auditCheck,
  };
}

export type UseWebhooksObservabilityModel = ReturnType<typeof useWebhooksObservability>;
