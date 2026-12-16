import { z } from 'zod';
import { EVENT_NAMES } from '../common/enums.js';

const FUTURE_TOLERANCE_MS = 5 * 60_000;
const PAST_TOLERANCE_MS = 30 * 24 * 60 * 60_000;

const eventNameSchema = z.enum(EVENT_NAMES);

const occurredAtSchema = z
  .iso
  .datetime({ offset: true })
  .transform((value) => new Date(value))
  .refine((date) => {
    const now = Date.now();
    return date.getTime() <= now + FUTURE_TOLERANCE_MS && date.getTime() >= now - PAST_TOLERANCE_MS;
  }, 'occurredAt is outside the accepted time window');

const metadataScalarSchema = z.union([
  z.string().max(500),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);
const metadataValueSchema = z.union([
  metadataScalarSchema,
  z.array(metadataScalarSchema).max(20),
]);
const metadataSchema = z
  .record(z.string().min(1).max(60), metadataValueSchema)
  .refine((value) => JSON.stringify(value).length <= 2048, 'metadata must be at most 2 KB')
  .default({});

export const ingestEventSchema = z.object({
  eventName: eventNameSchema,
  page: z.string().trim().min(1).max(255).startsWith('/'),
  metadata: metadataSchema,
  occurredAt: occurredAtSchema,
});

const filterShape = {
  eventName: eventNameSchema.optional(),
  userId: z.uuid().optional(),
  from: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional(),
  to: z.iso
    .datetime({ offset: true })
    .transform((value) => new Date(value))
    .optional(),
};

const validRange = (value: { from?: Date; to?: Date }): boolean =>
  !value.from || !value.to || value.from.getTime() <= value.to.getTime();

export const listEventsQuerySchema = z
  .object({
    ...filterShape,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  })
  .refine(validRange, 'from must be before or equal to to');

export const eventSummaryQuerySchema = z
  .object(filterShape)
  .refine(validRange, 'from must be before or equal to to');

export type IngestEventInput = z.infer<typeof ingestEventSchema>;
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type EventSummaryQuery = z.infer<typeof eventSummaryQuerySchema>;
