import { EventCategory } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  Min,
} from 'class-validator';
import { trimAndUppercase, trimString } from './transforms.js';

export class CreateEventDto {
  @Transform(trimAndUppercase)
  @IsString()
  @IsNotEmpty()
  eventCode!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  venue!: string;

  @IsEnum(EventCategory)
  category!: EventCategory;

  @IsDateString({ strict: true })
  dateTime!: string;

  @IsInt()
  @Min(0)
  @Max(10_000_000)
  ticketPricePaise!: number;

  @IsInt()
  @Min(0)
  @Max(100_000)
  totalSeats!: number;
}
