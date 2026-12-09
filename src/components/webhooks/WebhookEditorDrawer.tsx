import { formatWebhookEvent } from '../../utils/formatters';
import { Button, FormInput, RightDrawer } from '../ui';
import { ALL_WEBHOOK_EVENTS } from './shared';
import type { UseWebhooksObservabilityModel } from './useWebhooksObservability';

export function WebhookEditorDrawer({ vm }: { vm: UseWebhooksObservabilityModel }) {
  const {
    locale,
    t,
    drawerOpen,
    setDrawerOpen,
    editing,
    formName,
    setFormName,
    formUrl,
    setFormUrl,
    formSecret,
    setFormSecret,
    formEvents,
    formEnabled,
    setFormEnabled,
    saving,
    toggleEvent,
    handleSaveWebhook,
  } = vm;
  return (
    <>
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
    </>
  );
}
