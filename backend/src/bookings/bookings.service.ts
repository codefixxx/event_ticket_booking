import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { BookingStatus, EventStatus, type Booking } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateBookingDto } from './dto/create-booking.dto.js';

@Injectable()
export class BookingsService {
  constructor(private readonly prisma: PrismaService) {}

  async findMyBookings(userId: string) {
    return this.prisma.booking.findMany({
      where: { userId },
      include: {
        event: {
          select: {
            id: true,
            eventCode: true,
            name: true,
            venue: true,
            category: true,
            dateTime: true,
            status: true,
          },
        },
      },
      orderBy: [{ bookedAt: 'desc' }, { id: 'desc' }],
    });
  }

  async book(
    eventId: string,
    userId: string,
    dto: CreateBookingDto,
  ): Promise<Booking> {
    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            status: EventStatus;
            dateTime: Date;
            ticketPricePaise: number;
            seatsAvailable: number;
          }>
        >`
          SELECT "id", "status", "dateTime", "ticketPricePaise", "seatsAvailable"
          FROM "Event"
          WHERE "id" = ${eventId}::uuid
          FOR UPDATE
        `;

        if (locked.length === 0) {
          throw new NotFoundException('Event not found');
        }

        const existing = locked[0];
        if (existing.status !== 'ACTIVE') {
          throw new ConflictException('Cancelled events cannot be booked');
        }

        const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`
          SELECT clock_timestamp() AS "now"
        `;

        if (existing.dateTime.getTime() <= now.getTime()) {
          throw new ConflictException('Past events cannot be booked');
        }

        if (dto.tickets > existing.seatsAvailable) {
          throw new ConflictException('Not enough seats available');
        }

        await tx.event.update({
          where: { id: eventId },
          data: {
            seatsAvailable: { decrement: dto.tickets },
          },
        });

        const unitPricePaise = existing.ticketPricePaise;
        const totalPricePaise = unitPricePaise * dto.tickets;

        return tx.booking.create({
          data: {
            userId,
            eventId,
            tickets: dto.tickets,
            unitPricePaise,
            totalPricePaise,
            status: 'CONFIRMED',
          },
        });
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }

  async cancel(bookingId: string, userId: string): Promise<Booking> {
    return this.prisma.$transaction(
      async (tx) => {
        const bookingLookup = await tx.booking.findUnique({
          where: { id: bookingId },
          select: { eventId: true },
        });
        if (!bookingLookup) {
          throw new NotFoundException('Booking not found');
        }

        // Preserve global Event -> Booking lock order across all endpoints.
        const lockedEvents = await tx.$queryRaw<
          Array<{ id: string; dateTime: Date }>
        >`
          SELECT "id", "dateTime"
          FROM "Event"
          WHERE "id" = ${bookingLookup.eventId}::uuid
          FOR UPDATE
        `;
        if (lockedEvents.length === 0) {
          throw new NotFoundException('Event not found');
        }

        const lockedBookings = await tx.$queryRaw<
          Array<{
            id: string;
            userId: string;
            tickets: number;
            status: BookingStatus;
          }>
        >`
          SELECT "id", "userId", "tickets", "status"
          FROM "Booking"
          WHERE "id" = ${bookingId}::uuid
          FOR UPDATE
        `;
        if (lockedBookings.length === 0) {
          throw new NotFoundException('Booking not found');
        }

        const booking = lockedBookings[0];
        if (booking.userId !== userId) {
          throw new ForbiddenException('You can only cancel your own bookings');
        }
        if (booking.status !== 'CONFIRMED') {
          throw new ConflictException('Booking is already cancelled');
        }

        const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`
          SELECT clock_timestamp() AS "now"
        `;
        if (lockedEvents[0].dateTime.getTime() <= now.getTime()) {
          throw new ConflictException(
            'Cannot cancel booking after event has started',
          );
        }

        const updatedBooking = await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: 'CANCELLED',
            cancelledAt: now,
            cancellationReason: 'USER_REQUEST',
            cancelledById: userId,
          },
        });

        await tx.event.update({
          where: { id: bookingLookup.eventId },
          data: {
            seatsAvailable: { increment: booking.tickets },
          },
        });

        return updatedBooking;
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }
}
