import { Injectable, OnModuleInit } from '@nestjs/common';
import { AuthenticationContext, type AuthenticatedUser } from '@nestjs/authentication';
import { InjectModel } from '@nestjs/mongoose';
import type { Model, QueryFilter, Types } from 'mongoose';
import type { AuthUser } from '../auth/auth.types.js';
import { EVENT_NAMES, type EventName, type UserRole } from '../common/enums.js';
import { Event } from './event.schema.js';
import type {
  EventSummaryQuery,
  IngestEventInput,
  ListEventsQuery,
} from './event.schemas.js';

export interface EventView {
  id: string;
  eventName: EventName;
  userId: string;
  role: UserRole;
  page: string;
  metadata: Record<string, unknown>;
  userAgent: string | null;
  occurredAt: Date;
  receivedAt: Date;
}

export interface EventsPage {
  data: EventView[];
  meta: { page: number; limit: number; total: number; totalPages: number };
}

export interface EventSummary {
  total: number;
  byEventName: Record<EventName, number>;
}

type EventRow = Event & { _id: Types.ObjectId | string };
type EventFilter = Pick<EventSummaryQuery, 'eventName' | 'userId' | 'from' | 'to'>;

function buildFilter(query: EventFilter): QueryFilter<Event> {
  const filter: QueryFilter<Event> = {};
  if (query.eventName) filter.eventName = query.eventName;
  if (query.userId) filter.userId = query.userId;
  if (query.from || query.to) {
    filter.occurredAt = {
      ...(query.from ? { $gte: query.from } : {}),
      ...(query.to ? { $lte: query.to } : {}),
    };
  }
  return filter;
}

function toView(event: EventRow): EventView {
  return {
    id: event._id.toString(),
    eventName: event.eventName,
    userId: event.userId,
    role: event.role,
    page: event.page,
    metadata: event.metadata ?? {},
    userAgent: event.userAgent ?? null,
    occurredAt: event.occurredAt,
    receivedAt: event.receivedAt,
  };
}

@Injectable()
export class EventsService implements OnModuleInit {
  constructor(
    @InjectModel(Event.name) private readonly eventModel: Model<Event>,
    private readonly authContext: AuthenticationContext,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.eventModel.init();
  }

  async ingest(input: IngestEventInput, userAgent: string | null): Promise<EventView> {
    const user = this.authContext.requireUser() as AuthenticatedUser as AuthUser;
    const created = await this.eventModel.create({
      eventName: input.eventName,
      userId: user.id,
      role: user.role,
      page: input.page,
      metadata: input.metadata,
      userAgent,
      occurredAt: input.occurredAt,
      receivedAt: new Date(),
    });
    return toView(created as unknown as EventRow);
  }

  async list(query: ListEventsQuery): Promise<EventsPage> {
    const filter = buildFilter(query);
    const direction = query.sortOrder === 'asc' ? 1 : -1;
    const [rows, total] = await Promise.all([
      this.eventModel
        .find(filter)
        .sort({ occurredAt: direction, _id: direction })
        .skip((query.page - 1) * query.limit)
        .limit(query.limit)
        .lean<EventRow[]>()
        .exec(),
      this.eventModel.countDocuments(filter).exec(),
    ]);
    return {
      data: rows.map(toView),
      meta: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  async summary(query: EventSummaryQuery): Promise<EventSummary> {
    const filter = buildFilter(query);
    const [total, groups] = await Promise.all([
      this.eventModel.countDocuments(filter).exec(),
      this.eventModel
        .aggregate<{ _id: EventName; count: number }>([
          { $match: filter },
          { $group: { _id: '$eventName', count: { $sum: 1 } } },
        ])
        .exec(),
    ]);
    const byEventName = Object.fromEntries(
      EVENT_NAMES.map((name) => [name, 0]),
    ) as Record<EventName, number>;
    for (const group of groups) {
      if (group._id in byEventName) byEventName[group._id] = group.count;
    }
    return { total, byEventName };
  }
}
