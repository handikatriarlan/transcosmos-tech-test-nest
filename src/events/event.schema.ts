import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import type { EventName } from '../common/enums.js';
import type { UserRole } from '../common/enums.js';

@Schema({ collection: 'events', versionKey: false })
export class Event {
  @Prop({ required: true, type: String })
  eventName!: EventName;

  @Prop({ required: true, type: String })
  userId!: string;

  @Prop({ required: true, type: String })
  role!: UserRole;

  @Prop({ required: true, type: String })
  page!: string;

  @Prop({ type: Object, default: {} })
  metadata!: Record<string, unknown>;

  @Prop({ type: String, default: null })
  userAgent!: string | null;

  @Prop({ required: true, type: Date })
  occurredAt!: Date;

  @Prop({ required: true, type: Date })
  receivedAt!: Date;
}

export const EventSchema = SchemaFactory.createForClass(Event);

EventSchema.index({ eventName: 1, occurredAt: -1 });
EventSchema.index({ userId: 1, occurredAt: -1 });
EventSchema.index({ occurredAt: -1 });
