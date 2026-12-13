export type Role = 'USER' | 'ADMIN';

export type EventCategory =
  | 'CONCERT'
  | 'CONFERENCE'
  | 'SPORTS'
  | 'THEATRE'
  | 'OTHER';

export const EVENT_CATEGORIES: EventCategory[] = [
  'CONCERT',
  'CONFERENCE',
  'SPORTS',
  'THEATRE',
  'OTHER',
];

export type EventStatus = 'ACTIVE' | 'CANCELLED';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED';

export type CancellationReason =
  | 'USER_REQUEST'
  | 'EVENT_RESCHEDULED'
  | 'EVENT_CANCELLED';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export interface RegisterResponse {
  id: string;
  name: string;
  email: string;
  role: Role;
  createdAt: string;
}

export interface LoginResponse {
  accessToken: string;
  user: AuthUser;
}

export interface EventItem {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  ticketPricePaise: number;
  totalSeats: number;
  seatsAvailable: number;
  status: EventStatus;
  createdAt: string;
  updatedAt: string;
}

export interface BookingItem {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPricePaise: number;
  totalPricePaise: number;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
  cancellationReason: CancellationReason | null;
  cancelledById: string | null;
}

export interface BookingEventSummary {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  status: EventStatus;
}

export interface BookingWithEvent extends BookingItem {
  event: BookingEventSummary;
}

export interface ApiErrorPayload {
  statusCode?: number;
  message?: string | string[];
  error?: string;
}
