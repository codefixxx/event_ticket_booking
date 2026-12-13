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
  Validate,
  ValidateIf,
  type ValidationArguments,
  ValidatorConstraint,
  type ValidatorConstraintInterface,
} from 'class-validator';
import { trimString } from './transforms.js';

const isDefined = (_obj: SearchEventsQueryDto, value: unknown): boolean =>
  value !== undefined;

function parseIntegerQuery({ value }: { value: unknown }): unknown {
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^-?\d+$/.test(trimmed)) {
      return Number(trimmed);
    }
  }
  return value;
}

@ValidatorConstraint({ name: 'isToNotBeforeFrom', async: false })
class IsToNotBeforeFromConstraint implements ValidatorConstraintInterface {
  validate(toValue: unknown, args: ValidationArguments): boolean {
    const obj = args.object as SearchEventsQueryDto;
    if (typeof obj.from !== 'string' || typeof toValue !== 'string') {
      return true;
    }
    const fromMs = Date.parse(obj.from);
    const toMs = Date.parse(toValue);
    if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
      return true;
    }
    return toMs >= fromMs;
  }

  defaultMessage(): string {
    return 'to must not be earlier than from';
  }
}

@ValidatorConstraint({ name: 'isMaxPriceNotLessThanMinPrice', async: false })
class IsMaxPriceNotLessThanMinPriceConstraint
  implements ValidatorConstraintInterface
{
  validate(maxValue: unknown, args: ValidationArguments): boolean {
    const obj = args.object as SearchEventsQueryDto;
    if (typeof obj.minPrice !== 'number' || typeof maxValue !== 'number') {
      return true;
    }
    if (!Number.isInteger(obj.minPrice) || !Number.isInteger(maxValue)) {
      return true;
    }
    return maxValue >= obj.minPrice;
  }

  defaultMessage(): string {
    return 'maxPrice must not be less than minPrice';
  }
}

export class SearchEventsQueryDto {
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
  from?: string;

  @ValidateIf(isDefined)
  @IsDateString({ strict: true })
  @Validate(IsToNotBeforeFromConstraint)
  to?: string;

  @ValidateIf(isDefined)
  @Transform(parseIntegerQuery)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  minPrice?: number;

  @ValidateIf(isDefined)
  @Transform(parseIntegerQuery)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  @Validate(IsMaxPriceNotLessThanMinPriceConstraint)
  maxPrice?: number;
}
