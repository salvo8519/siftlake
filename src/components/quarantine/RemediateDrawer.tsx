import { Button, FormInput, FormTextarea, RightDrawer } from '../ui';
import type { UseQuarantineModel } from './useQuarantine';

export function RemediateDrawer({ vm }: { vm: UseQuarantineModel }) {
  const {
    locale,
    t,
    editingRow,
    setEditingRow,
    editMode,
    fieldEntries,
    setFieldEntries,
    jsonText,
    setJsonText,
    note,
    setNote,
    reprocessError,
    reprocessing,
    switchEditMode,
    handleReprocess,
  } = vm;
  return (
    <>
      {/* Remediate & Reprocess RightDrawer */}
      <RightDrawer
        open={Boolean(editingRow)}
        onClose={() => setEditingRow(null)}
        title={editingRow ? `${t.quarantine.drawerTitle} #${editingRow.id}` : t.quarantine.drawerTitle}
        subtitle={t.quarantine.drawerSubtitle}
        widthClass="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" size="md" onClick={() => setEditingRow(null)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="quarantine-reprocess-form" variant="primary" size="md" loading={reprocessing}>
              {reprocessing ? t.quarantine.reprocessingBtn : t.quarantine.reprocessBtn}
            </Button>
          </div>
        }
      >
        {editingRow && (
          <form id="quarantine-reprocess-form" onSubmit={handleReprocess} className="space-y-4">
            <div className="rounded-md border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/35 px-3 py-2 text-xs">
              <p className="font-mono text-[11px] font-semibold text-amber-900 dark:text-amber-300">
                {editingRow.source_id} · {editingRow.error_code}
              </p>
              <p className="mt-0.5 text-amber-800 dark:text-amber-200/90">{editingRow.error_detail}</p>
            </div>

            {reprocessError && (
              <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
                {reprocessError}
              </div>
            )}

            {/* Mode Switcher: Guided Fields vs Advanced JSON */}
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {locale === 'it' ? 'Campi del record da correggere' : 'Record fields to fix'}
              </span>
              <div className="inline-flex rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => switchEditMode('fields')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    editMode === 'fields'
                      ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {locale === 'it' ? 'Campi guidati' : 'Guided fields'}
                </button>
                <button
                  type="button"
                  onClick={() => switchEditMode('json')}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    editMode === 'json'
                      ? 'bg-white dark:bg-[#161d26] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {locale === 'it' ? 'JSON avanzato' : 'Advanced JSON'}
                </button>
              </div>
            </div>

            {editMode === 'fields' && fieldEntries.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa]/60 dark:bg-[#0f141a]/60 p-3.5 sm:grid-cols-2">
                {fieldEntries.map((entry, idx) => (
                  <label key={entry.key} className="block space-y-1">
                    <span className="block font-mono text-[11px] font-medium text-slate-600 dark:text-slate-300">
                      {entry.key}
                    </span>
                    <FormInput
                      type="text"
                      value={entry.value}
                      onChange={(e) => {
                        const nextVal = e.target.value;
                        setFieldEntries((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, value: nextVal } : item)),
                        );
                      }}
                    />
                  </label>
                ))}
              </div>
            ) : (
              <label className="block space-y-1">
                <span className="sr-only">{t.quarantine.jsonEditorLabel}</span>
                <FormTextarea
                  rows={12}
                  required
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  className="p-3 font-mono"
                />
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.quarantine.noteLabel}</span>
              <FormInput
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={t.quarantine.notePlaceholder}
                className="py-2"
              />
            </label>
          </form>
        )}
      </RightDrawer>
    </>
  );
}
