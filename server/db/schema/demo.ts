import { doublePrecision, index, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';
import { tenants } from './identity.js';

export const realEstateAssets = pgTable(
  'real_estate_assets',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    assetCode: text('asset_code').notNull(),
    municipalityCode: text('municipality_code').notNull(),
    zoneCode: text('zone_code').notNull(),
    propertyType: text('property_type').notNull(),
    areaSqm: doublePrecision('area_sqm').notNull(),
    priceEur: doublePrecision('price_eur').notNull(),
    quoteDate: text('quote_date').notNull(),
    sourceRunId: uuid('source_run_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.assetCode] }),
    index('idx_re_assets_tenant_muni').on(table.tenantId, table.municipalityCode, table.zoneCode),
    index('idx_re_assets_tenant_price').on(table.tenantId, table.priceEur),
    index('idx_re_assets_tenant_quote').on(table.tenantId, table.quoteDate),
  ],
);

export const infrastructureWorks = pgTable(
  'infrastructure_works',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    workCode: text('work_code').notNull(),
    contractorName: text('contractor_name').notNull(),
    category: text('category').notNull(),
    progressPct: doublePrecision('progress_pct').notNull(),
    budgetEur: doublePrecision('budget_eur').notNull(),
    reportedAt: text('reported_at').notNull(),
    sourceRunId: uuid('source_run_id').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.tenantId, table.workCode] }),
    index('idx_infra_works_tenant_cat').on(table.tenantId, table.category),
    index('idx_infra_works_tenant_budget').on(table.tenantId, table.budgetEur),
  ],
);
