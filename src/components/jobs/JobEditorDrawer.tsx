import { FlaskConical } from 'lucide-react';
import type { JobExtractionMode } from '../../types/collector';
import { Button, FormInput, FormSelect, RightDrawer, VisualScheduleBuilder } from '../ui';
import { ALL_FORMATS } from './shared';
import type { UseJobsModel } from './useJobs';

export function JobEditorDrawer({ vm }: { vm: UseJobsModel }) {
  const {
    locale,
    t,
    calendars,
    sources,
    drawerOpen,
    setDrawerOpen,
    editingJob,
    fName,
    setFName,
    fDesc,
    setFDesc,
    fSourceId,
    setFSourceId,
    fCron,
    setFCron,
    fScheduleConfig,
    setFScheduleConfig,
    fMode,
    setFMode,
    fBasePath,
    setFBasePath,
    fRecursive,
    setFRecursive,
    fIncludeRegex,
    setFIncludeRegex,
    fExcludeRegex,
    setFExcludeRegex,
    fFormats,
    fDelimiter,
    setFDelimiter,
    fExcelSheet,
    setFExcelSheet,
    fSkipRows,
    setFSkipRows,
    fUnpackArchives,
    setFUnpackArchives,
    fRetryMax,
    setFRetryMax,
    fTimeout,
    setFTimeout,
    fEnabled,
    setFEnabled,
    saving,
    formError,
    previewLoading,
    previewResult,
    toggleFormat,
    handleTestRegexLive,
    handleSaveJob,
  } = vm;
  return (
    <>
      {/* Create / Edit Job Drawer */}
      <RightDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={editingJob ? t.jobsView.drawerEditTitle : t.jobsView.drawerCreateTitle}
        subtitle={t.jobsView.drawerSubtitle}
        widthClass="max-w-2xl"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setDrawerOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="job-crud-form" variant="primary" loading={saving}>
              {saving ? t.common.saving : t.common.save}
            </Button>
          </div>
        }
      >
        <form id="job-crud-form" onSubmit={handleSaveJob} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 px-3 py-2 text-xs text-red-700 dark:text-red-300">
              {formError}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldName}</span>
              <FormInput
                type="text"
                required
                value={fName}
                onChange={(e) => setFName(e.target.value)}
                placeholder={locale === 'it' ? 'Importazione Giornaliera Ordini' : 'Daily Orders Import'}
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldSource}</span>
              <FormSelect required value={fSourceId} onChange={(e) => setFSourceId(e.target.value)}>
                {sources.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.id} · {s.connector.toUpperCase()})
                  </option>
                ))}
              </FormSelect>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldDesc}</span>
            <FormInput type="text" value={fDesc} onChange={(e) => setFDesc(e.target.value)} />
          </label>

          <label className="block space-y-1">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldMode}</span>
            <FormSelect value={fMode} onChange={(e) => setFMode(e.target.value as JobExtractionMode)}>
              <option value="latest">{t.jobsView.modeLatest}</option>
              <option value="incremental">{t.jobsView.modeIncremental}</option>
              <option value="aggregate">{t.jobsView.modeAggregate}</option>
            </FormSelect>
          </label>

          {/* Visual Schedule Builder + Operational Calendars & Exceptions */}
          <VisualScheduleBuilder
            cronExpression={fCron}
            scheduleConfig={fScheduleConfig}
            calendars={calendars}
            onChange={(nextCron, nextCfg) => {
              setFCron(nextCron);
              setFScheduleConfig(nextCfg);
            }}
          />

          {/* Folder & Regex Matching */}
          <div className="rounded-lg border border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#161d26] p-3 space-y-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="sm:col-span-2 block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.jobsView.fieldBasePath}
                </span>
                <FormInput
                  type="text"
                  value={fBasePath}
                  onChange={(e) => setFBasePath(e.target.value)}
                  placeholder="/incoming/export"
                  className="font-mono"
                />
              </label>
              <div className="flex items-end pb-2">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={fRecursive}
                    onChange={(e) => setFRecursive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                  />
                  <span>{t.jobsView.fieldRecursive}</span>
                </label>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.jobsView.fieldIncludeRegex}
                </span>
                <FormInput
                  type="text"
                  value={fIncludeRegex}
                  onChange={(e) => setFIncludeRegex(e.target.value)}
                  placeholder="^export_.*\.(csv|xlsx|zip)$"
                  className="font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  {t.jobsView.fieldExcludeRegex}
                </span>
                <FormInput
                  type="text"
                  value={fExcludeRegex}
                  onChange={(e) => setFExcludeRegex(e.target.value)}
                  placeholder="^(~\$|\.|tmp_).*"
                  className="font-mono"
                />
              </label>
            </div>

            {/* Allowed Formats */}
            <div className="space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldFormats}
              </span>
              <div className="flex flex-wrap gap-2">
                {ALL_FORMATS.map((fmt) => {
                  const checked = fFormats.includes(fmt);
                  return (
                    <label
                      key={fmt}
                      className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-[11px] uppercase transition-colors ${
                        checked
                          ? 'border-blue-600 dark:border-blue-500 bg-blue-50 dark:bg-blue-950/60 font-semibold text-blue-800 dark:text-blue-300'
                          : 'border-[#dde3ec] dark:border-[#293545] bg-white dark:bg-[#0f141a] text-slate-600 dark:text-slate-300 hover:bg-[#f5f7fa] dark:hover:bg-[#1e2733]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleFormat(fmt)}
                        className="h-3.5 w-3.5 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                      />
                      <span>{fmt}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Live Regex Preview Button + Result Table */}
            <div className="flex items-center justify-between border-t border-[#e9eef5] dark:border-[#1e2836] pt-2.5">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {previewResult
                  ? `${t.jobsView.previewSummary}: ${previewResult.summary.totalScanned} / ${previewResult.summary.matchedCount} / ${previewResult.summary.excludedCount}`
                  : locale === 'it'
                    ? 'Verifica quali file vengono inclusi o esclusi dalle regole Regex.'
                    : 'Verify which files are matched or excluded by your Regex rules.'}
              </span>
              <Button
                variant="secondary"
                size="xs"
                loading={previewLoading}
                icon={<FlaskConical className="h-3.5 w-3.5" />}
                onClick={() => void handleTestRegexLive()}
              >
                {previewLoading ? t.jobsView.testingRegexBtn : t.jobsView.testRegexBtn}
              </Button>
            </div>

            {previewResult && (
              <div className="rounded-md border border-[#dde3ec] dark:border-[#293545] bg-[#f5f7fa] dark:bg-[#0f141a]">
                {!previewResult.ok || previewResult.regexError ? (
                  <p className="p-2.5 font-mono text-[11px] text-red-700 dark:text-red-400">
                    {previewResult.regexError ?? 'Regex validation error'}
                  </p>
                ) : (
                  <div className="max-h-44 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-[#dde3ec] dark:border-[#293545] bg-[#eef2f6] dark:bg-[#1e2733] text-[10px] uppercase text-slate-500 dark:text-slate-300">
                        <tr>
                          <th className="px-2.5 py-1.5">File</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Formato' : 'Format'}</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Esito' : 'Match'}</th>
                          <th className="px-2.5 py-1.5">{locale === 'it' ? 'Dettaglio' : 'Detail'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#e9eef5] dark:divide-[#1e2836]">
                        {previewResult.matches.map((c, idx) => (
                          <tr key={`${c.path}-${idx}`}>
                            <td className="px-2.5 py-1.5 font-mono text-slate-800 dark:text-slate-200">{c.filename}</td>
                            <td className="px-2.5 py-1.5 font-mono uppercase text-slate-500 dark:text-slate-400">
                              {c.format}
                            </td>
                            <td
                              className={`px-2.5 py-1.5 font-semibold ${
                                c.status === 'MATCHED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {c.status === 'MATCHED'
                                ? locale === 'it'
                                  ? 'Incluso'
                                  : 'Matched'
                                : locale === 'it'
                                  ? 'Escluso'
                                  : 'Excluded'}
                            </td>
                            <td className="px-2.5 py-1.5 text-slate-500 dark:text-slate-400">{c.reason}</td>
                          </tr>
                        ))}
                        {previewResult.matches.length === 0 && (
                          <tr>
                            <td colSpan={4} className="px-2.5 py-4 text-center text-slate-400 dark:text-slate-500">
                              {t.common.noData}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Parser Options */}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldDelimiter}
              </span>
              <FormSelect value={fDelimiter} onChange={(e) => setFDelimiter(e.target.value)}>
                <option value="auto">{locale === 'it' ? 'Automatico' : 'Auto'}</option>
                <option value=",">{locale === 'it' ? 'Virgola (,)' : 'Comma (,)'}</option>
                <option value=";">{locale === 'it' ? 'Punto e virgola (;)' : 'Semicolon (;)'}</option>
                <option value="\t">{locale === 'it' ? 'Tabulazione (\\t)' : 'Tab (\\t)'}</option>
                <option value="|">{locale === 'it' ? 'Barra verticale (|)' : 'Pipe (|)'}</option>
              </FormSelect>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                {t.jobsView.fieldExcelSheet}
              </span>
              <FormInput
                type="text"
                value={fExcelSheet}
                onChange={(e) => setFExcelSheet(e.target.value)}
                placeholder="Sheet1"
                className="font-mono"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldSkipRows}</span>
              <FormInput
                type="number"
                min={0}
                max={100}
                value={fSkipRows}
                onChange={(e) => setFSkipRows(Number(e.target.value) || 0)}
                className="font-mono tabular-nums"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldRetryMax}</span>
              <FormInput
                type="number"
                min={0}
                max={10}
                value={fRetryMax}
                onChange={(e) => setFRetryMax(Number(e.target.value) || 0)}
                className="font-mono tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.jobsView.fieldTimeout}</span>
              <FormInput
                type="number"
                min={5}
                max={3600}
                value={fTimeout}
                onChange={(e) => setFTimeout(Number(e.target.value) || 120)}
                className="font-mono tabular-nums"
              />
            </label>
            <div className="flex flex-col justify-end gap-2 pb-1">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={fUnpackArchives}
                  onChange={(e) => setFUnpackArchives(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                />
                <span>{t.jobsView.fieldUnpackArchives}</span>
              </label>
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={fEnabled}
                  onChange={(e) => setFEnabled(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 dark:border-[#293545] text-blue-700"
                />
                <span>{t.jobsView.fieldEnabled}</span>
              </label>
            </div>
          </div>
        </form>
      </RightDrawer>
    </>
  );
}
