import { Transform } from 'class-transformer';
import { IsBoolean, ValidateIf } from 'class-validator';

function parseBooleanQuery({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

export class ListEventsQueryDto {
  @ValidateIf((_obj, value: unknown) => value !== undefined)
  @Transform(parseBooleanQuery)
  @IsBoolean()
  includePast?: boolean;
}
