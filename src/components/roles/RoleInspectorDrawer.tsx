import { Pencil } from 'lucide-react';
import { Button, DetailField, DetailGrid, DetailSection, DetailStatus, RightDrawer } from '../ui';
import { ALL_PERMISSIONS } from './shared';
import type { UseRolesReadyModel } from './useRoles';

export function RoleInspectorDrawer({ vm }: { vm: UseRolesReadyModel }) {
  const { t, isIt, canManageRoles, inspectingRole, setInspectingRole, openEditDrawer, formatUserCount } = vm;
  return (
    <>
      {/* Read-only Role Detail Inspector Drawer */}
      <RightDrawer
        open={Boolean(inspectingRole)}
        onClose={() => setInspectingRole(null)}
        title={inspectingRole?.name ?? (isIt ? 'Dettaglio Ruolo' : 'Role Details')}
        subtitle={
          inspectingRole
            ? `${formatUserCount(inspectingRole.userCount)} · ${
                inspectingRole.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel
              }`
            : undefined
        }
        footer={
          inspectingRole ? (
            <div className="flex items-center justify-end gap-2">
              <Button variant="secondary" onClick={() => setInspectingRole(null)}>
                {t.common.close}
              </Button>
              {canManageRoles && (
                <Button
                  variant="primary"
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectingRole;
                    setInspectingRole(null);
                    openEditDrawer(target);
                  }}
                >
                  {t.rolesView.editBtn}
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        {inspectingRole && (
          <div className="space-y-5">
            <DetailSection title={isIt ? 'Identità Ruolo' : 'Role Identity'}>
              <DetailGrid>
                <DetailField
                  label={t.rolesView.colCode}
                  value={inspectingRole.code}
                  mono
                  copyValue={inspectingRole.code}
                />
                <DetailField
                  label={t.rolesView.colType}
                  value={
                    <DetailStatus
                      tone={inspectingRole.isSystem ? 'blue' : 'emerald'}
                      label={inspectingRole.isSystem ? t.rolesView.systemLabel : t.rolesView.customLabel}
                    />
                  }
                />
                <DetailField label={t.rolesView.colUsers} value={String(inspectingRole.userCount)} mono />
                <DetailField
                  label={isIt ? 'Aggiornato il' : 'Updated At'}
                  value={
                    inspectingRole.updatedAt
                      ? new Date(inspectingRole.updatedAt).toLocaleString(isIt ? 'it-IT' : 'en-US')
                      : undefined
                  }
                  mono
                />
                <DetailField
                  label={isIt ? 'Descrizione' : 'Description'}
                  value={inspectingRole.description}
                  fullWidth
                />
              </DetailGrid>
            </DetailSection>

            <DetailSection
              title={`${t.rolesView.colPermissions} (${inspectingRole.permissions.length}/${ALL_PERMISSIONS.length})`}
              noDivider
            >
              <div className="divide-y divide-[#e9eef5] dark:divide-[#1e2836] rounded-md border border-[#dde3ec] dark:border-[#293545]">
                {inspectingRole.permissions.map((permCode) => {
                  const meta = ALL_PERMISSIONS.find((p) => p.code === permCode);
                  return (
                    <div key={permCode} className="px-3 py-2.5 text-xs">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {meta ? (isIt ? meta.labelIt : meta.labelEn) : permCode}
                      </div>
                      {meta && (
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          {isIt ? meta.descIt : meta.descEn}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </DetailSection>
          </div>
        )}
      </RightDrawer>
    </>
  );
}
