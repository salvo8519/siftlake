import {
  Check,
  Copy,
  Edit3,
  ExternalLink,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthContext';
import { useI18n } from '../i18n/I18nContext';
import { useEventStream } from '../realtime/EventStreamContext';
import type {
  MetricsSummaryResponse,
  PaginatedWebhookDeliveriesResponse,
  WebhookDeliveryRecord,
  WebhookEventType,
  WebhookRecord,
} from '../types/collector';
import { formatWebhookEvent } from '../utils/formatters';
import {
  Button,
  ConfirmModal,
  DetailCodeBlock,
  DetailField,
  DetailGrid,
  DetailSection,
  DetailStatus,
  FormInput,
  RightDrawer,
  RowActionMenu,
  SectionCard,
  TablePagination,
  usePagination,
  useToast,
} from './ui';

const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  'pipeline.failed',
  'pipeline.partial',
  'pipeline.completed',
  'quarantine.threshold',
  'security.auth_failed',
];

export function WebhooksObservabilityPanel() {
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

  return (
    <div className="space-y-5">
      {/* Prometheus & Security Runtime Summary */}
      <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/60 dark:bg-[#1e2733]/50 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-blue-700 dark:text-blue-400" />
            <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-800 dark:text-slate-200">
              {t.webhooks.sloTitle}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              icon={
                copiedProm ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )
              }
              onClick={() => void handleCopyPromUrl()}
            >
              {t.webhooks.copyPromBtn}
            </Button>
            <a
              href={metrics?.prometheusPath ?? '/metrics'}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#1e2733] px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-[#eef2f6] dark:hover:bg-[#253040] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>{t.webhooks.openPromBtn}</span>
            </a>
            <Button
              variant="secondary"
              size="sm"
              disabled={loading}
              icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
              onClick={() => void loadAll()}
            >
              {t.common.refresh}
            </Button>
          </div>
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Latenza API (p50 / p95)' : 'API Latency (p50 / p95)'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {obs ? `${obs.latencyP50Ms} / ${obs.latencyP95Ms} ms` : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Successo Pipeline' : 'Pipeline Success'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {obs ? `${obs.pipelineSuccessRatePct}%` : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Quarantena Aperta' : 'Open Quarantine'}
            </p>
            <p className="mt-0.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
              {obs ? obs.openQuarantineRows : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Integrità Audit' : 'Audit Integrity'}
            </p>
            <p
              className={`mt-0.5 text-sm font-semibold ${
                auditCheck?.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
              }`}
            >
              {auditCheck
                ? auditCheck.valid
                  ? locale === 'it'
                    ? `Valida (${auditCheck.checkedCount})`
                    : `Valid (${auditCheck.checkedCount})`
                  : locale === 'it'
                    ? 'Anomalia'
                    : 'Broken'
                : '—'}
            </p>
          </div>
          <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] px-3 py-2.5">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {locale === 'it' ? 'Protezione Segreti' : 'Secrets Encryption'}
            </p>
            <p className="mt-0.5 text-sm font-semibold text-blue-700 dark:text-blue-400">
              {obs?.secretsEncryptedAtRest ? (locale === 'it' ? 'Attiva (cifrata)' : 'Active (encrypted)') : '—'}
            </p>
          </div>
        </div>
      </div>

      {/* Configured Alert Webhooks Table */}
      <SectionCard
        title={t.webhooks.heading}
        subtitle={t.webhooks.subtitle}
        noPadding
        overflowHidden
        actions={
          <Button
            variant="primary"
            size="sm"
            disabled={!canManage}
            icon={<Plus className="h-3.5 w-3.5" />}
            onClick={openCreateDrawer}
          >
            {t.webhooks.newBtn}
          </Button>
        }
      >
        {webhooks.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {t.webhooks.emptyWebhooks}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5">{t.webhooks.colName}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colUrl}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colEvents}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colSecret}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colStatus}</th>
                  <th className="px-4 py-2.5 text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {hooksPag.pageItems.map((hook) => (
                  <tr
                    key={hook.id}
                    onClick={() => setInspectingHook(hook)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">{hook.name}</td>
                    <td
                      className="max-w-[240px] truncate px-3 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300"
                      title={hook.url}
                    >
                      {hook.url}
                    </td>
                    <td className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {hook.events.map((ev) => formatWebhookEvent(ev, locale)).join(', ')}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300">
                      {hook.hasSecret ? t.webhooks.signedLabel : t.webhooks.unsignedLabel}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold">
                      <span
                        className={
                          hook.enabled ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        {hook.enabled ? t.common.active : t.common.paused}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right" onClick={(e) => e.stopPropagation()}>
                      <RowActionMenu
                        ariaLabel={`${t.common.actions} ${hook.name}`}
                        items={[
                          {
                            id: 'test',
                            label: t.webhooks.actionTest,
                            icon: <Send className="h-3.5 w-3.5" />,
                            disabled: !canManage || testingId === hook.id,
                            onClick: () => void handleSendTest(hook),
                          },
                          {
                            id: 'edit',
                            label: t.webhooks.actionEdit,
                            icon: <Edit3 className="h-3.5 w-3.5" />,
                            disabled: !canManage,
                            onClick: () => openEditDrawer(hook),
                          },
                          {
                            id: 'toggle',
                            label: t.webhooks.actionToggle,
                            icon: hook.enabled ? (
                              <PauseCircle className="h-3.5 w-3.5" />
                            ) : (
                              <PlayCircle className="h-3.5 w-3.5" />
                            ),
                            disabled: !canManage,
                            onClick: () => void handleToggleEnabled(hook),
                          },
                          {
                            id: 'delete',
                            label: t.webhooks.actionDelete,
                            icon: <Trash2 className="h-3.5 w-3.5" />,
                            danger: true,
                            disabled: !canManage,
                            onClick: () => setDeleteTarget(hook),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          page={hooksPag.page}
          pageSize={hooksPag.pageSize}
          totalItems={hooksPag.totalItems}
          totalPages={hooksPag.totalPages}
          onPageChange={hooksPag.setPage}
          onPageSizeChange={hooksPag.setPageSize}
        />
      </SectionCard>

      {/* Webhook Delivery Ledger */}
      <SectionCard title={t.webhooks.deliveriesTitle} noPadding overflowHidden>
        {deliveries.length === 0 ? (
          <div className="px-4 py-8 text-center text-xs text-slate-400 dark:text-slate-500">
            {t.webhooks.emptyDeliveries}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6]/80 dark:bg-[#1e2733]/90 text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                  <th className="px-4 py-2.5">{t.webhooks.colDeliveredAt}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colName}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colEvent}</th>
                  <th className="px-3 py-2.5">{t.webhooks.colHttp}</th>
                  <th className="px-4 py-2.5 text-right">{t.webhooks.colLatency}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                {deliveries.map((d) => (
                  <tr
                    key={d.id}
                    onClick={() => setInspectingDelivery(d)}
                    className="cursor-pointer hover:bg-[#f5f7fa] dark:hover:bg-[#1c2532] transition-colors"
                  >
                    <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {new Date(d.deliveredAt).toLocaleString(dateFmt)}
                    </td>
                    <td className="px-3 py-2.5 font-medium text-slate-900 dark:text-slate-100">{d.webhookName}</td>
                    <td className="px-3 py-2.5 text-[11px] text-blue-700 dark:text-blue-400">
                      {formatWebhookEvent(d.eventType, locale)}
                    </td>
                    <td className="px-3 py-2.5 text-[11px]">
                      <span
                        className={`font-semibold ${
                          d.status === 'DELIVERED'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {d.status === 'DELIVERED'
                          ? locale === 'it'
                            ? 'Consegnato'
                            : 'Delivered'
                          : locale === 'it'
                            ? 'Fallito'
                            : 'Failed'}
                        {d.httpStatus ? ` (HTTP ${d.httpStatus})` : ''}
                      </span>
                      {d.errorMessage && (
                        <span className="ml-2 text-slate-400 dark:text-slate-500" title={d.errorMessage}>
                          · {d.errorMessage.slice(0, 60)}
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
                      {d.latencyMs} ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <TablePagination
          totalItems={deliveriesTotal}
          page={delivPage}
          pageSize={delivPageSize}
          onPageChange={setDelivPage}
          onPageSizeChange={(sz) => {
            setDelivPageSize(sz);
            setDelivPage(1);
          }}
        />
      </SectionCard>

      {/* Read-only Webhook Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingHook)}
        onClose={() => setInspectingHook(null)}
        title={inspectingHook?.name ?? (locale === 'it' ? 'Dettaglio Webhook' : 'Webhook Details')}
        subtitle={inspectingHook?.id}
        footer={
          inspectingHook ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingHook(null)}>
                {t.common.close}
              </Button>
              {canManage && (
                <Button
                  variant="primary"
                  icon={<Edit3 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingHook;
                    setInspectingHook(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.webhooks.actionEdit}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingHook && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Endpoint & Sicurezza' : 'Endpoint & Security'}>
              <DetailGrid>
                <DetailField
                  label="Webhook ID"
                  value={inspectingHook.id}
                  mono
                  copyValue={inspectingHook.id}
                  fullWidth
                />
                <DetailField label="URL" value={inspectingHook.url} mono copyValue={inspectingHook.url} fullWidth />
                <DetailField
                  label={t.webhooks.colStatus}
                  value={
                    <DetailStatus
                      tone={inspectingHook.enabled ? 'emerald' : 'slate'}
                      label={inspectingHook.enabled ? t.common.active : t.common.paused}
                    />
                  }
                />
                <DetailField
                  label={t.webhooks.colSecret}
                  value={inspectingHook.hasSecret ? t.webhooks.signedLabel : t.webhooks.unsignedLabel}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Creato il' : 'Created At'}
                  value={new Date(inspectingHook.createdAt).toLocaleString(dateFmt)}
                  mono
                />
                <DetailField
                  label={locale === 'it' ? 'Aggiornato il' : 'Updated At'}
                  value={new Date(inspectingHook.updatedAt).toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection title={`${t.webhooks.colEvents} (${inspectingHook.events.length})`} noDivider>
              <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                {inspectingHook.events.map((ev) => (
                  <div key={ev} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="font-medium text-slate-800 dark:text-slate-200">
                      {formatWebhookEvent(ev, locale)}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{ev}</span>
                  </div>
                ))}
              </div>
            </DetailSection>
          </div>
        )}
      </RightDrawer>

      {/* Read-only Webhook Delivery Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingDelivery)}
        onClose={() => setInspectingDelivery(null)}
        title={
          inspectingDelivery
            ? `${locale === 'it' ? 'Consegna' : 'Delivery'} #${inspectingDelivery.id}`
            : locale === 'it'
              ? 'Dettaglio Consegna'
              : 'Delivery Detail'
        }
        subtitle={
          inspectingDelivery
            ? `${inspectingDelivery.webhookName} · ${formatWebhookEvent(inspectingDelivery.eventType, locale)}`
            : undefined
        }
        footer={
          <Button variant="secondary" onClick={() => setInspectingDelivery(null)}>
            {t.common.close}
          </Button>
        }
      >
        {inspectingDelivery && (
          <div className="space-y-5">
            <DetailSection
              title={locale === 'it' ? 'Esito Consegna' : 'Delivery Outcome'}
              noDivider={!inspectingDelivery.errorMessage}
            >
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Consegna' : 'Delivery ID'}
                  value={`#${inspectingDelivery.id}`}
                  mono
                />
                <DetailField
                  label={t.webhooks.colHttp}
                  value={
                    <DetailStatus
                      tone={inspectingDelivery.status === 'DELIVERED' ? 'emerald' : 'red'}
                      label={`${
                        inspectingDelivery.status === 'DELIVERED'
                          ? locale === 'it'
                            ? 'Consegnato'
                            : 'Delivered'
                          : locale === 'it'
                            ? 'Fallito'
                            : 'Failed'
                      }${inspectingDelivery.httpStatus ? ` (HTTP ${inspectingDelivery.httpStatus})` : ''}`}
                    />
                  }
                />
                <DetailField label={t.webhooks.colName} value={inspectingDelivery.webhookName} />
                <DetailField
                  label={t.webhooks.colEvent}
                  value={formatWebhookEvent(inspectingDelivery.eventType, locale)}
                />
                <DetailField label={t.webhooks.colLatency} value={`${inspectingDelivery.latencyMs} ms`} mono />
                <DetailField
                  label={t.webhooks.colDeliveredAt}
                  value={new Date(inspectingDelivery.deliveredAt).toLocaleString(dateFmt)}
                  mono
                />
              </DetailGrid>
            </DetailSection>

            {inspectingDelivery.errorMessage && (
              <DetailSection title={locale === 'it' ? 'Messaggio di Errore' : 'Error Message'} noDivider>
                <DetailCodeBlock content={inspectingDelivery.errorMessage} />
              </DetailSection>
            )}
          </div>
        )}
      </RightDrawer>

      {/* Create / Edit Webhook RightDrawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editing ? t.webhooks.drawerEditTitle : t.webhooks.drawerCreateTitle}
        subtitle={t.webhooks.drawerSubtitle}
        footer={
          <>
            <Button variant="secondary" size="md" onClick={() => setDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="webhook-form"
              variant="primary"
              size="md"
              loading={saving}
              disabled={formEvents.length === 0}
            >
              {saving ? t.common.saving : t.common.save}
            </Button>
          </>
        }
      >
        <form id="webhook-form" onSubmit={(e) => void handleSaveWebhook(e)} className="space-y-4">
          <div>
            <label htmlFor="wh-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.webhooks.fieldName}
            </label>
            <FormInput
              id="wh-name"
              type="text"
              required
              value={formName}
              onChange={(e) => setFormName(e.target.value)}
              placeholder="Ops Alert Channel"
              className="mt-1 py-2"
            />
          </div>

          <div>
            <label htmlFor="wh-url" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.webhooks.fieldUrl}
            </label>
            <FormInput
              id="wh-url"
              type="url"
              required
              value={formUrl}
              onChange={(e) => setFormUrl(e.target.value)}
              placeholder="https://hooks.example.com/services/udc"
              className="mt-1 py-2 font-mono"
            />
          </div>

          <div>
            <label htmlFor="wh-secret" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              {t.webhooks.fieldSecret}
            </label>
            <FormInput
              id="wh-secret"
              type="password"
              value={formSecret}
              onChange={(e) => setFormSecret(e.target.value)}
              placeholder="whsec_..."
              className="mt-1 py-2 font-mono"
            />
            {editing?.hasSecret && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{t.webhooks.fieldSecretHint}</p>
            )}
          </div>

          <div>
            <p className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">{t.webhooks.fieldEvents}</p>
            <div className="space-y-1.5">
              {ALL_WEBHOOK_EVENTS.map((ev) => {
                const checked = formEvents.includes(ev);
                return (
                  <label
                    key={ev}
                    className={`flex cursor-pointer items-center justify-between gap-2.5 rounded-lg border px-3 py-2 text-xs transition-colors ${
                      checked
                        ? 'border-blue-300 dark:border-blue-700 bg-blue-50/50 dark:bg-blue-950/35'
                        : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleEvent(ev)}
                        className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
                      />
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {formatWebhookEvent(ev, locale)}
                      </span>
                    </span>
                    <span className="font-mono text-[10px] text-slate-400 dark:text-slate-500">{ev}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={formEnabled}
              onChange={(e) => setFormEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0f141a] text-blue-700 dark:text-blue-500"
            />
            <span>{t.webhooks.fieldEnabled}</span>
          </label>
        </form>
      </RightDrawer>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={t.webhooks.deleteConfirmTitle}
        description={
          deleteTarget
            ? `${deleteTarget.name} (${deleteTarget.url}) — ${t.webhooks.deleteConfirmDesc}`
            : t.webhooks.deleteConfirmDesc
        }
        confirmLabel={t.common.delete}
        cancelLabel={t.common.cancel}
        tone="danger"
        busy={deleting}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
