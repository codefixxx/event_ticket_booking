import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { Roles } from '../auth/decorators/roles.decorator.js';
import {
  type AuthenticatedUser,
  JwtAuthGuard,
} from '../auth/guards/jwt-auth.guard.js';
import { RolesGuard } from '../auth/guards/roles.guard.js';
import { AddSeatsDto } from './dto/add-seats.dto.js';
import { CreateEventDto } from './dto/create-event.dto.js';
import { ListEventsQueryDto } from './dto/list-events-query.dto.js';
import { SearchEventsQueryDto } from './dto/search-events-query.dto.js';
import { UpdateEventDto } from './dto/update-event.dto.js';
import { EventsService } from './events.service.js';

@Controller('api/events')
@UseGuards(JwtAuthGuard, RolesGuard)
export class EventsController {
  constructor(private readonly eventsService: EventsService) {}

  @Get()
  findAll(
    @Query() query: ListEventsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.eventsService.findAll(query.includePast === true, user.role);
  }

  @Get('search')
  search(@Query() query: SearchEventsQueryDto) {
    return this.eventsService.search(query);
  }

  @Post()
  @Roles('ADMIN')
  create(@Body() dto: CreateEventDto) {
    return this.eventsService.create(dto);
  }

  @Put(':id')
  @Roles('ADMIN')
  update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: UpdateEventDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.eventsService.update(id, dto, user.id);
  }

  @Post(':id/add-seats')
  @HttpCode(HttpStatus.OK)
  @Roles('ADMIN')
  addSeats(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AddSeatsDto,
  ) {
    return this.eventsService.addSeats(id, dto);
  }

  @Delete(':id')
  @Roles('ADMIN')
  remove(
    @Param('id', new ParseUUIDPipe()) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.eventsService.remove(id, user.id);
  }
}
