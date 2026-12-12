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

export class CreateEventDto {
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  )
  @IsString()
  @IsNotEmpty()
  eventCode!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  name!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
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
