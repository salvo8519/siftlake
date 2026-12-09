import { RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { useI18n } from '../i18n/I18nContext';
import { BackupsSection } from './security/BackupsSection';
import { KmsSection } from './security/KmsSection';
import { MtlsSection } from './security/MtlsSection';
import { OidcSection } from './security/OidcSection';
import { QueueSection } from './security/QueueSection';
import { Button, PageHeader, SectionCard } from './ui';

export type SecurityTab = 'oidc' | 'kms' | 'mtls' | 'queue' | 'backups';

export function EnterpriseSecurityView({ section, refreshSignal }: { section: SecurityTab; refreshSignal: number }) {
  const { locale } = useI18n();
  const isIt = locale === 'it';
  const [localRefresh, setLocalRefresh] = useState(0);
  const [loading, setLoading] = useState(false);

  const combinedRefresh = refreshSignal + localRefresh;

  const sectionMeta: Record<SecurityTab, { title: string; subtitle: string }> = {
    oidc: {
      title: 'SSO / OIDC',
      subtitle: isIt
        ? 'Configura autenticazione aziendale OpenID Connect (Keycloak, Microsoft Entra ID, Okta) e mappatura automatica dei ruoli.'
        : 'Configure enterprise OpenID Connect SSO (Keycloak, Microsoft Entra ID, Okta) and automatic group-to-role mapping.',
    },
    kms: {
      title: isIt ? 'Chiavi & KMS' : 'Keys & KMS',
      subtitle: isIt
        ? 'Gestisci il provider di cifratura (Locale, HashiCorp Vault, AWS KMS, GCP KMS) e la rotazione delle chiavi senza downtime.'
        : 'Manage the encryption key provider (Local Key Ring, HashiCorp Vault, AWS KMS, GCP KMS) and zero-downtime key rotation.',
    },
    mtls: {
      title: isIt ? 'Certificati mTLS' : 'mTLS Certificates',
      subtitle: isIt
        ? 'Carica e monitora certificati X.509 client e CA bundle per connettori con autenticazione TLS mutua.'
        : 'Upload and monitor client X.509 certificates and CA bundles for mutual-TLS authenticated connectors.',
    },
    queue: {
      title: isIt ? 'Coda Asincrona' : 'Async Queue',
      subtitle: isIt
        ? 'Configura NATS JetStream per l’offload asincrono di payload pesanti, monitora i worker e rigioca i job in Dead Letter Queue.'
        : 'Configure NATS JetStream for async heavy payload offload, monitor workers, and replay Dead Letter Queue jobs.',
    },
    backups: {
      title: isIt ? 'Backup & Ripristino' : 'Backups & Restore',
      subtitle: isIt
        ? 'Crea snapshot cifrati AES-256-GCM con checksum SHA-256 e verifica l’integrità reale del ripristino.'
        : 'Create AES-256-GCM encrypted snapshots with SHA-256 checksums and verify end-to-end restore integrity.',
    },
  };

  const currentMeta = sectionMeta[section];

  return (
    <div className="space-y-4">
      <PageHeader
        title={currentMeta.title}
        subtitle={currentMeta.subtitle}
        actions={
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={loading}
            icon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
            onClick={() => setLocalRefresh((n) => n + 1)}
          >
            {isIt ? 'Aggiorna' : 'Refresh'}
          </Button>
        }
      />

      <SectionCard noPadding>
        <div className="p-5">
          {section === 'oidc' && <OidcSection refreshSignal={combinedRefresh} onLoadingChange={setLoading} />}
          {section === 'kms' && <KmsSection refreshSignal={combinedRefresh} onLoadingChange={setLoading} />}
          {section === 'mtls' && <MtlsSection refreshSignal={combinedRefresh} onLoadingChange={setLoading} />}
          {section === 'queue' && <QueueSection refreshSignal={combinedRefresh} onLoadingChange={setLoading} />}
          {section === 'backups' && <BackupsSection refreshSignal={combinedRefresh} onLoadingChange={setLoading} />}
        </div>
      </SectionCard>
    </div>
  );
}
