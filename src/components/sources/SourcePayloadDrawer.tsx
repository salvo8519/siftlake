import { Upload } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { useI18n } from '../../i18n/I18nContext';
import type { CollectorSourceRecord, VirtualSourceFile } from '../../types/collector';
import { formatBytes } from '../../utils/formatters';
import { Button, FormInput, FormTextarea, RightDrawer, useToast } from '../ui';

interface SourcePayloadDrawerProps {
  source: CollectorSourceRecord | null;
  files: VirtualSourceFile[];
  onClose: () => void;
  onSaved: () => Promise<void>;
}

export function SourcePayloadDrawer({ source, files, onClose, onSaved }: SourcePayloadDrawerProps) {
  const { authFetch } = useAuth();
  const { locale, t } = useI18n();
  const { pushToast } = useToast();

  const [payloadFilename, setPayloadFilename] = useState('');
  const [payloadContent, setPayloadContent] = useState('');
  const [payloadFileId, setPayloadFileId] = useState<string | undefined>(undefined);
  const [savingPayload, setSavingPayload] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!source) return;
    const matching = files.filter((f) => f.sourceId === source.id);
    const active = matching.find((f) => f.active) ?? matching[0];
    setPayloadFileId(active?.id);
    setPayloadFilename(active?.filename ?? `${source.id}_latest.${source.format}`);
    setPayloadContent(active?.content ?? '');
  }, [source, files]);

  const handleSavePayload = async (e: FormEvent) => {
    e.preventDefault();
    if (!source) return;
    setSavingPayload(true);
    try {
      const res = await authFetch(`/api/sources/${encodeURIComponent(source.id)}/files`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileId: payloadFileId,
          filename: payloadFilename,
          content: payloadContent,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        pushToast('error', body.error ?? `HTTP ${res.status}`);
        return;
      }
      onClose();
      pushToast('success', `Payload '${payloadFilename}' salvato.`);
      await onSaved();
    } finally {
      setSavingPayload(false);
    }
  };

  const handleUploadPayload = async (ev: ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const isBinary = ['xlsx', 'xls', 'zip', 'pdf'].includes(ext);
    if (isBinary) {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result ?? ''));
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      const b64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
      setPayloadFilename(file.name);
      setPayloadContent(`base64:${b64}`);
    } else {
      const content = await file.text();
      setPayloadFilename(file.name);
      setPayloadContent(content);
    }
    setPayloadFileId(undefined);
    ev.target.value = '';
  };

  return (
    <RightDrawer
      open={Boolean(source)}
      onClose={onClose}
      title={source ? `${t.sources.drawerPayloadTitle} · ${source.id}` : t.sources.drawerPayloadTitle}
      subtitle={t.sources.drawerPayloadSubtitle}
      widthClass="max-w-xl"
      footer={
        <div className="flex items-center justify-between gap-2">
          <div>
            <input
              ref={uploadInputRef}
              type="file"
              accept=".csv,.xlsx,.xls,.json,.jsonl,.ndjson,.xml,.txt,.zip,.pdf"
              onChange={(e) => void handleUploadPayload(e)}
              className="hidden"
            />
            <Button
              variant="secondary"
              icon={<Upload className="h-3.5 w-3.5" />}
              onClick={() => uploadInputRef.current?.click()}
            >
              {t.sources.uploadFileBtn}
            </Button>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="payload-edit-form" variant="primary" loading={savingPayload}>
              {savingPayload ? t.common.saving : t.sources.savePayloadBtn}
            </Button>
          </div>
        </div>
      }
    >
      <form id="payload-edit-form" onSubmit={(e) => void handleSavePayload(e)} className="space-y-4">
        <label className="block space-y-1">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300">{t.sources.filenameLabel}</span>
          <FormInput
            type="text"
            required
            value={payloadFilename}
            onChange={(e) => setPayloadFilename(e.target.value)}
            className="font-mono"
          />
        </label>
        {payloadContent.startsWith('base64:') ? (
          <div className="rounded-md border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/35 p-4 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
            <p className="font-semibold">{locale === 'it' ? 'File binario caricato' : 'Binary file loaded'}</p>
            <p className="font-mono text-[11px] text-blue-800 dark:text-blue-300">
              {payloadFilename} · ~{formatBytes(Math.round(((payloadContent.length - 7) * 3) / 4), locale)}
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">
              {locale === 'it'
                ? 'Pronto per essere salvato ed elaborato dal parser universale (Excel, ZIP o PDF). Usa "Importa file" per sostituirlo.'
                : 'Ready to save and process through the universal parser (Excel, ZIP, or PDF). Use "Import file" to replace.'}
            </p>
          </div>
        ) : (
          <FormTextarea
            rows={16}
            required
            value={payloadContent}
            onChange={(e) => setPayloadContent(e.target.value)}
            className="font-mono text-[11px] leading-relaxed"
          />
        )}
      </form>
    </RightDrawer>
  );
}
