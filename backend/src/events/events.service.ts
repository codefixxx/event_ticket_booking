import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { EventStatus, Prisma, Role, type Event } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { AddSeatsDto } from './dto/add-seats.dto.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { SearchEventsQueryDto } from './dto/search-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';

function isEventCodeUniqueViolation(error: unknown): boolean {
  if (
    !(error instanceof Prisma.PrismaClientKnownRequestError) ||
    error.code !== 'P2002'
  ) {
    return false;
  }

  const target = error.meta?.target;
  if (Array.isArray(target) && target.includes('eventCode')) {
    return true;
  }

  const driverFields = (
    error.meta?.driverAdapterError as
      | { cause?: { constraint?: { fields?: string[] } } }
      | undefined
  )?.cause?.constraint?.fields;
  if (Array.isArray(driverFields) && driverFields.includes('eventCode')) {
    return true;
  }

  return error.message.includes('Event_eventCode_key');
}

@Injectable()
export class EventsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(includePast: boolean, role: Role): Promise<Event[]> {
    if (includePast && role !== 'ADMIN') {
      throw new ForbiddenException('Only admins can include past events');
    }

    const now = new Date();

    return this.prisma.event.findMany({
      where: {
        status: 'ACTIVE',
        ...(includePast ? {} : { dateTime: { gte: now } }),
      },
      orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
    });
  }

  async search(query: SearchEventsQueryDto): Promise<Event[]> {
    const now = new Date();
    const dateFilters: Prisma.DateTimeFilter<'Event'> = { gte: now };

    if (query.from !== undefined) {
      const fromDate = new Date(query.from);
      if (fromDate.getTime() > now.getTime()) {
        dateFilters.gte = fromDate;
      }
    }
    if (query.to !== undefined) {
      dateFilters.lte = new Date(query.to);
    }

    const priceFilters: Prisma.IntFilter<'Event'> = {};
    if (query.minPrice !== undefined) {
      priceFilters.gte = query.minPrice;
    }
    if (query.maxPrice !== undefined) {
      priceFilters.lte = query.maxPrice;
    }

    const where: Prisma.EventWhereInput = {
      status: 'ACTIVE',
      dateTime: dateFilters,
      ...(query.name !== undefined
        ? { name: { contains: query.name, mode: 'insensitive' } }
        : {}),
      ...(query.venue !== undefined
        ? { venue: { contains: query.venue, mode: 'insensitive' } }
        : {}),
      ...(query.category !== undefined ? { category: query.category } : {}),
      ...(query.minPrice !== undefined || query.maxPrice !== undefined
        ? { ticketPricePaise: priceFilters }
        : {}),
    };

    return this.prisma.event.findMany({
      where,
      orderBy: [{ dateTime: 'asc' }, { id: 'asc' }],
    });
  }

  async create(dto: CreateEventDto): Promise<Event> {
    const eventCode = dto.eventCode.trim().toUpperCase();
    const name = dto.name.trim();
    const venue = dto.venue.trim();
    const dateTime = new Date(dto.dateTime);

    if (Number.isNaN(dateTime.getTime()) || dateTime.getTime() <= Date.now()) {
      throw new BadRequestException('Event dateTime must be in the future');
    }

    try {
      return await this.prisma.event.create({
        data: {
          eventCode,
          name,
          venue,
          category: dto.category,
          dateTime,
          ticketPricePaise: dto.ticketPricePaise,
          totalSeats: dto.totalSeats,
          seatsAvailable: dto.totalSeats,
          status: 'ACTIVE',
        },
      });
    } catch (error) {
      if (isEventCodeUniqueViolation(error)) {
        throw new ConflictException('Event code already exists');
      }
      throw error;
    }
  }

  async update(
    id: string,
    dto: UpdateEventDto,
    adminUserId: string,
  ): Promise<Event> {
    return this.prisma.$transaction(async (tx) => {
      // Lock the Event row first so concurrent reschedules serialize their audit chain.
      const locked = await tx.$queryRaw<
        Array<{ id: string; status: EventStatus; dateTime: Date }>
      >`
        SELECT "id", "status", "dateTime"
        FROM "Event"
        WHERE "id" = ${id}::uuid
        FOR UPDATE
      `;

      if (locked.length === 0) {
        throw new NotFoundException('Event not found');
      }

      const existing = locked[0];
      if (existing.status !== 'ACTIVE') {
        throw new ConflictException('Cancelled events cannot be updated');
      }

      const data: Prisma.EventUpdateInput = {};
      if (dto.eventCode !== undefined) {
        data.eventCode = dto.eventCode.trim().toUpperCase();
      }
      if (dto.name !== undefined) {
        data.name = dto.name.trim();
      }
      if (dto.venue !== undefined) {
        data.venue = dto.venue.trim();
      }
      if (dto.category !== undefined) {
        data.category = dto.category;
      }
      if (dto.ticketPricePaise !== undefined) {
        data.ticketPricePaise = dto.ticketPricePaise;
      }

      let newDateTime: Date | undefined;
      let dateChanged = false;
      if (dto.dateTime !== undefined) {
        newDateTime = new Date(dto.dateTime);
        if (Number.isNaN(newDateTime.getTime())) {
          throw new BadRequestException('Invalid event dateTime');
        }
        dateChanged = newDateTime.getTime() !== existing.dateTime.getTime();
        if (dateChanged) {
          const [{ isFuture }] = await tx.$queryRaw<
            Array<{ isFuture: boolean }>
          >`
            SELECT (${newDateTime}::timestamptz > clock_timestamp()) AS "isFuture"
          `;
          if (!isFuture) {
            throw new BadRequestException(
              'Event dateTime must be in the future',
            );
          }
          data.dateTime = newDateTime;
        }
      }

      let updated: Event;
      try {
        updated = await tx.event.update({
          where: { id },
          data,
        });
      } catch (error) {
        if (isEventCodeUniqueViolation(error)) {
          throw new ConflictException('Event code already exists');
        }
        throw error;
      }

      if (dateChanged && newDateTime) {
        // Use clock_timestamp() while holding the Event row lock so concurrent
        // reschedules never record an out-of-order transaction_timestamp().
        await tx.$executeRaw`
          INSERT INTO "EventChangeHistory" ("id", "eventId", "previousDateTime", "newDateTime", "changedById", "changedAt")
          VALUES (${randomUUID()}::uuid, ${id}::uuid, ${existing.dateTime}, ${newDateTime}, ${adminUserId}::uuid, clock_timestamp())
        `;
      }

      return updated;
    },
    { maxWait: 10_000, timeout: 15_000 });
  }

  async addSeats(id: string, dto: AddSeatsDto): Promise<Event> {
    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            status: EventStatus;
            totalSeats: number;
            dateTime: Date;
          }>
        >`
          SELECT "id", "status", "totalSeats", "dateTime"
          FROM "Event"
          WHERE "id" = ${id}::uuid
          FOR UPDATE
        `;

        if (locked.length === 0) {
          throw new NotFoundException('Event not found');
        }

        const existing = locked[0];
        if (existing.status !== 'ACTIVE') {
          throw new ConflictException('Cannot add seats to a cancelled event');
        }

        const [{ now }] = await tx.$queryRaw<Array<{ now: Date }>>`
          SELECT clock_timestamp() AS "now"
        `;

        if (existing.dateTime.getTime() <= now.getTime()) {
          throw new ConflictException('Cannot add seats to a past event');
        }

        if (existing.totalSeats + dto.seats > 100_000) {
          throw new ConflictException(
            'Adding seats would exceed maximum event capacity of 100000',
          );
        }

        return tx.event.update({
          where: { id },
          data: {
            totalSeats: { increment: dto.seats },
            seatsAvailable: { increment: dto.seats },
          },
        });
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }

  async remove(
    id: string,
    adminUserId: string,
  ): Promise<{ action: 'DELETED'; id: string } | { action: 'CANCELLED'; event: Event }> {
    return this.prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRaw<
          Array<{ id: string; status: EventStatus }>
        >`
          SELECT "id", "status"
          FROM "Event"
          WHERE "id" = ${id}::uuid
          FOR UPDATE
        `;

        if (locked.length === 0) {
          throw new NotFoundException('Event not found');
        }

        if (locked[0].status !== 'ACTIVE') {
          throw new ConflictException('Event is already cancelled');
        }

        const existingBooking = await tx.booking.findFirst({
          where: { eventId: id },
          select: { id: true },
        });

        if (!existingBooking) {
          await tx.event.delete({ where: { id } });
          return { action: 'DELETED' as const, id };
        }

        let updatedEvent = await tx.event.update({
          where: { id },
          data: { status: 'CANCELLED' },
        });

        const cancelledBookings = await tx.$queryRaw<
          Array<{ tickets: number }>
        >`
          UPDATE "Booking"
          SET "status" = 'CANCELLED',
              "cancelledAt" = clock_timestamp(),
              "cancellationReason" = 'EVENT_CANCELLED',
              "cancelledById" = ${adminUserId}::uuid
          WHERE "eventId" = ${id}::uuid
            AND "status" = 'CONFIRMED'
          RETURNING "tickets"
        `;

        const seatsToRestore = cancelledBookings.reduce(
          (sum, row) => sum + row.tickets,
          0,
        );
        if (seatsToRestore > 0) {
          updatedEvent = await tx.event.update({
            where: { id },
            data: { seatsAvailable: { increment: seatsToRestore } },
          });
        }

        return { action: 'CANCELLED' as const, event: updatedEvent };
      },
      { maxWait: 10_000, timeout: 15_000 },
    );
  }
}
