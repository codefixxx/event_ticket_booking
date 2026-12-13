import { IsInt, Max, Min } from 'class-validator';

export class CreateBookingDto {
  @IsInt()
  @Min(1)
  @Max(200)
  tickets!: number;
}
