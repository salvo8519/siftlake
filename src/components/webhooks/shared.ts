import type { WebhookEventType } from '../../types/collector';

export const ALL_WEBHOOK_EVENTS: WebhookEventType[] = [
  'pipeline.failed',
  'pipeline.partial',
  'pipeline.completed',
  'quarantine.threshold',
  'security.auth_failed',
];
