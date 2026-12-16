import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { Can } from '@nestjs/authorization';
import { ApiCookieAuth, ApiCreatedResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { EventPolicy } from './event.policy.js';
import {
  eventSummaryQuerySchema,
  ingestEventSchema,
  listEventsQuerySchema,
  type EventSummaryQuery,
  type IngestEventInput,
  type ListEventsQuery,
} from './event.schemas.js';
import {
  EventsService,
  type EventsPage,
  type EventSummary,
  type EventView,
} from './events.service.js';

@ApiTags('events')
@ApiCookieAuth('sid')
@Controller('events')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post()
  @Can(EventPolicy, 'ingest')
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @ApiCreatedResponse({ description: 'Website event accepted and stored' })
  ingest(
    @Body({ schema: ingestEventSchema }) body: IngestEventInput,
    @Req() request: Request,
  ): Promise<EventView> {
    const userAgent = request.headers['user-agent'] ?? null;
    return this.events.ingest(body, userAgent);
  }

  @Get()
  @Can(EventPolicy, 'view')
  @ApiOkResponse({ description: 'Paginated event list (admin only)' })
  list(@Query({ schema: listEventsQuerySchema }) query: ListEventsQuery): Promise<EventsPage> {
    return this.events.list(query);
  }

  @Get('summary')
  @Can(EventPolicy, 'view')
  @ApiOkResponse({ description: 'Event totals grouped by event name (admin only)' })
  summary(
    @Query({ schema: eventSummaryQuerySchema }) query: EventSummaryQuery,
  ): Promise<EventSummary> {
    return this.events.summary(query);
  }
}
