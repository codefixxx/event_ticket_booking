import { apiRequest } from '@/api/client';
import type { BookingItem, BookingWithEvent } from '@/types/api';

export function getMyBookingsRequest(
  token: string,
  options?: { signal?: AbortSignal; onUnauthorized?: () => void },
): Promise<BookingWithEvent[]> {
  return apiRequest<BookingWithEvent[]>('/api/bookings/me', {
    token,
    signal: options?.signal,
    onUnauthorized: options?.onUnauthorized,
  });
}

export function bookTicketsRequest(
  token: string,
  eventId: string,
  tickets: number,
  onUnauthorized?: () => void,
): Promise<BookingItem> {
  return apiRequest<BookingItem>(`/api/events/${eventId}/book`, {
    method: 'POST',
    body: { tickets },
    token,
    onUnauthorized,
  });
}

export function cancelBookingRequest(
  token: string,
  bookingId: string,
  onUnauthorized?: () => void,
): Promise<BookingItem> {
  return apiRequest<BookingItem>(`/api/bookings/${bookingId}/cancel`, {
    method: 'POST',
    token,
    onUnauthorized,
  });
}
