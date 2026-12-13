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
  ValidateIf,
} from 'class-validator';
import { trimAndUppercase, trimString } from './transforms.js';

function hasAnyUpdatableField(obj: UpdateEventDto): boolean {
  return (
    obj.eventCode !== undefined ||
    obj.name !== undefined ||
    obj.venue !== undefined ||
    obj.category !== undefined ||
    obj.dateTime !== undefined ||
    obj.ticketPricePaise !== undefined
  );
}

const isDefined = (_obj: UpdateEventDto, value: unknown): boolean =>
  value !== undefined;

export class UpdateEventDto {
  // Runs validation when eventCode is provided OR when the entire body is empty ({}).
  @ValidateIf(
    (obj: UpdateEventDto, value: unknown) =>
      value !== undefined || !hasAnyUpdatableField(obj),
  )
  @Transform(trimAndUppercase)
  @IsString({
    message: 'At least one valid updatable field must be provided',
  })
  @IsNotEmpty()
  eventCode?: string;

  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  name?: string;

  @ValidateIf(isDefined)
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  venue?: string;

  @ValidateIf(isDefined)
  @IsEnum(EventCategory)
  category?: EventCategory;

  @ValidateIf(isDefined)
  @IsDateString({ strict: true })
  dateTime?: string;

  @ValidateIf(isDefined)
  @IsInt()
  @Min(0)
  @Max(10_000_000)
  ticketPricePaise?: number;
}
