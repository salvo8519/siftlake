import assert from 'node:assert/strict';
import fs from 'node:fs';
import { describe, it } from 'node:test';
import { API_VERSION, APP_VERSION, buildOpenApiSpec } from '../server/openapi.js';

function extractPublicV1RoutesFromSource(): Array<{ method: string; openApiPath: string }> {
  const source = fs.readFileSync(new URL('../server/routes/publicV1.ts', import.meta.url), 'utf8');
  const routeRegex = /router\.(get|post|put|patch|delete)\(\s*['"`](\/api\/v1\/[^'"`]+)['"`]/g;
  const routes: Array<{ method: string; openApiPath: string }> = [];
  for (const match of source.matchAll(routeRegex)) {
    const method = match[1].toLowerCase();
    const openApiPath = match[2].replace(/:([a-zA-Z0-9_]+)/g, '{$1}');
    routes.push({ method, openApiPath });
  }
  return routes;
}

describe('OpenAPI 3.1.0 Specification & Route Parity', () => {
  it('produces a valid OpenAPI 3.1.0 document aligned with version.json', () => {
    const spec = buildOpenApiSpec();
    assert.equal(spec.openapi, '3.1.0');
    assert.equal(spec.info.version, API_VERSION);
    assert.ok(APP_VERSION.length > 0);
    assert.ok(Array.isArray(spec.servers) && spec.servers.length >= 1);
    assert.ok(spec.components.securitySchemes.ApiKeyAuth);
    assert.ok(spec.components.securitySchemes.BearerSessionAuth);
    assert.ok(spec.components.schemas.ErrorEnvelope);
    assert.ok(spec.components.schemas.DatasetSchema);
    assert.ok(spec.components.schemas.DatasetRecord);
  });

  it('documents every /api/v1/* endpoint registered in server/routes/publicV1.ts', () => {
    const spec = buildOpenApiSpec();
    const specPaths = spec.paths as Record<string, Record<string, unknown>>;
    const registeredRoutes = extractPublicV1RoutesFromSource();

    assert.ok(registeredRoutes.length >= 10, `expected >= 10 public v1 routes, found ${registeredRoutes.length}`);

    for (const { method, openApiPath } of registeredRoutes) {
      const pathItem = specPaths[openApiPath];
      assert.ok(pathItem, `OpenAPI spec is missing path '${openApiPath}' registered in server/routes/publicV1.ts`);
      assert.ok(
        pathItem[method],
        `OpenAPI spec path '${openApiPath}' is missing HTTP method '${method.toUpperCase()}'`,
      );
    }
  });
});
