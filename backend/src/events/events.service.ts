import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import { Prisma, type Event } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import { CreateEventDto } from './dto/create-event.dto.js';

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
}
