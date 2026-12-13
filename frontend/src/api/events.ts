import { apiRequest } from '@/api/client';
import type { EventCategory, EventItem } from '@/types/api';

export interface SearchEventsParams {
  name?: string;
  venue?: string;
  category?: EventCategory;
  from?: string;
  to?: string;
  minPrice?: number;
  maxPrice?: number;
}

export function listEventsRequest(
  token: string,
  options: {
    includePast?: boolean;
    signal?: AbortSignal;
    onUnauthorized?: () => void;
  } = {},
): Promise<EventItem[]> {
  const query = options.includePast ? '?includePast=true' : '';
  return apiRequest<EventItem[]>(`/api/events${query}`, {
    token,
    signal: options.signal,
    onUnauthorized: options.onUnauthorized,
  });
}

export function searchEventsRequest(
  token: string,
  params: SearchEventsParams,
  options: { signal?: AbortSignal; onUnauthorized?: () => void } = {},
): Promise<EventItem[]> {
  const search = new URLSearchParams();
  if (params.name) search.set('name', params.name);
  if (params.venue) search.set('venue', params.venue);
  if (params.category) search.set('category', params.category);
  if (params.from) search.set('from', params.from);
  if (params.to) search.set('to', params.to);
  if (params.minPrice !== undefined)
    search.set('minPrice', String(params.minPrice));
  if (params.maxPrice !== undefined)
    search.set('maxPrice', String(params.maxPrice));

  const qs = search.toString();
  return apiRequest<EventItem[]>(
    `/api/events/search${qs ? `?${qs}` : ''}`,
    {
      token,
      signal: options.signal,
      onUnauthorized: options.onUnauthorized,
    },
  );
}

export interface CreateEventPayload {
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  ticketPricePaise: number;
  totalSeats: number;
}

export type UpdateEventPayload = Partial<Omit<CreateEventPayload, 'totalSeats'>>;

export function createEventRequest(
  token: string,
  payload: CreateEventPayload,
  onUnauthorized?: () => void,
): Promise<EventItem> {
  return apiRequest<EventItem>('/api/events', {
    method: 'POST',
    body: payload,
    token,
    onUnauthorized,
  });
}

export function updateEventRequest(
  token: string,
  eventId: string,
  payload: UpdateEventPayload,
  onUnauthorized?: () => void,
): Promise<EventItem> {
  return apiRequest<EventItem>(`/api/events/${eventId}`, {
    method: 'PUT',
    body: payload,
    token,
    onUnauthorized,
  });
}

export function addSeatsRequest(
  token: string,
  eventId: string,
  seats: number,
  onUnauthorized?: () => void,
): Promise<EventItem> {
  return apiRequest<EventItem>(`/api/events/${eventId}/add-seats`, {
    method: 'POST',
    body: { seats },
    token,
    onUnauthorized,
  });
}

export function deleteEventRequest(
  token: string,
  eventId: string,
  onUnauthorized?: () => void,
): Promise<unknown> {
  return apiRequest<unknown>(`/api/events/${eventId}`, {
    method: 'DELETE',
    token,
    onUnauthorized,
  });
}
