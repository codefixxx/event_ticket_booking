import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventStatus, type Booking } from '@prisma/client';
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
}
