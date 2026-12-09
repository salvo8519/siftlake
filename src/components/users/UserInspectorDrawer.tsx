import { Pencil } from 'lucide-react';
import { formatPermissionLabel } from '../../utils/formatters';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import type { UseUsersReadyModel } from './useUsers';

export function UserInspectorDrawer({ vm }: { vm: UseUsersReadyModel }) {
  const { t, locale, inspectingUser, setInspectingUser, canModifyRow, openEditDrawer } = vm;
  return (
    <>
      {/* Read-only User Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingUser)}
        onClose={() => setInspectingUser(null)}
        title={inspectingUser?.fullName ?? (locale === 'it' ? 'Dettaglio Utente' : 'User Details')}
        subtitle={inspectingUser ? `@${inspectingUser.username} · ${inspectingUser.roleName}` : undefined}
        footer={
          inspectingUser ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingUser(null)}>
                {t.common.close}
              </Button>
              {canModifyRow(inspectingUser) && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingUser;
                    setInspectingUser(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.usersView.editBtn}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingUser && (
          <div className="space-y-5">
            <DetailSection title={locale === 'it' ? 'Profilo & Accesso' : 'Profile & Access'}>
              <DetailGrid>
                <DetailField
                  label={locale === 'it' ? 'ID Utente' : 'User ID'}
                  value={inspectingUser.id}
                  mono
                  copyValue={inspectingUser.id}
                  fullWidth
                />
                <DetailField
                  label={t.usersView.colUsername}
                  value={inspectingUser.username}
                  mono
                  copyValue={inspectingUser.username}
                />
                <DetailField
                  label={t.usersView.colStatus}
                  value={
                    <DetailStatus
                      tone={inspectingUser.active ? 'emerald' : 'slate'}
                      label={inspectingUser.active ? t.usersView.activeLabel : t.usersView.disabledLabel}
                    />
                  }
                />
                <DetailField
                  label="Email"
                  value={inspectingUser.email}
                  mono
                  copyValue={inspectingUser.email}
                  fullWidth
                />
                <DetailField label={t.usersView.colRole} value={inspectingUser.roleName} />
                <DetailField
                  label={t.usersView.colCreated}
                  value={
                    inspectingUser.createdAt
                      ? new Date(inspectingUser.createdAt).toLocaleString(locale === 'it' ? 'it-IT' : 'en-US')
                      : undefined
                  }
                  mono
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection
              title={`${locale === 'it' ? 'Permessi Effettivi' : 'Effective Permissions'} (${inspectingUser.permissions.length})`}
              noDivider
            >
              {inspectingUser.permissions.length === 0 ? (
                <p className="text-xs text-slate-400 dark:text-slate-500">—</p>
              ) : (
                <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                  {inspectingUser.permissions.map((perm) => (
                    <div key={perm} className="px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                      {formatPermissionLabel(perm, locale)}
                    </div>
                  ))}
                </div>
              )}
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </>
  );
}
