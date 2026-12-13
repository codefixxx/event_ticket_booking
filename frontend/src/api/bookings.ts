import { apiRequest } from '@/api/client';
import type { BookingItem } from '@/types/api';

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
