import { IsInt, Max, Min } from 'class-validator';

export class AddSeatsDto {
  @IsInt()
  @Min(1)
  @Max(100_000)
  seats!: number;
}
