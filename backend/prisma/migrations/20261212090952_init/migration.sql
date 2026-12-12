-- CreateEnum
CREATE TYPE "Role" AS ENUM ('USER', 'ADMIN');

-- CreateEnum
CREATE TYPE "EventCategory" AS ENUM ('CONCERT', 'CONFERENCE', 'SPORTS', 'THEATRE', 'OTHER');

-- CreateEnum
CREATE TYPE "EventStatus" AS ENUM ('ACTIVE', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('CONFIRMED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CancellationReason" AS ENUM ('USER_REQUEST', 'EVENT_RESCHEDULED', 'EVENT_CANCELLED');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL DEFAULT 'USER',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Event" (
    "id" UUID NOT NULL,
    "eventCode" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "venue" TEXT NOT NULL,
    "category" "EventCategory" NOT NULL,
    "dateTime" TIMESTAMPTZ(6) NOT NULL,
    "ticketPricePaise" INTEGER NOT NULL,
    "totalSeats" INTEGER NOT NULL,
    "seatsAvailable" INTEGER NOT NULL,
    "status" "EventStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "Event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventChangeHistory" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "previousDateTime" TIMESTAMPTZ(6) NOT NULL,
    "newDateTime" TIMESTAMPTZ(6) NOT NULL,
    "changedById" UUID NOT NULL,
    "changedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EventChangeHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Booking" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "tickets" INTEGER NOT NULL,
    "unitPricePaise" INTEGER NOT NULL,
    "totalPricePaise" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'CONFIRMED',
    "bookedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledAt" TIMESTAMPTZ(6),
    "cancellationReason" "CancellationReason",
    "cancelledById" UUID,

    CONSTRAINT "Booking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "Event_eventCode_key" ON "Event"("eventCode");

-- CreateIndex
CREATE INDEX "Event_status_dateTime_idx" ON "Event"("status", "dateTime");

-- CreateIndex
CREATE INDEX "Event_category_status_dateTime_idx" ON "Event"("category", "status", "dateTime");

-- CreateIndex
CREATE INDEX "Event_ticketPricePaise_idx" ON "Event"("ticketPricePaise");

-- CreateIndex
CREATE INDEX "EventChangeHistory_eventId_changedAt_idx" ON "EventChangeHistory"("eventId", "changedAt");

-- CreateIndex
CREATE INDEX "Booking_userId_bookedAt_idx" ON "Booking"("userId", "bookedAt");

-- CreateIndex
CREATE INDEX "Booking_eventId_status_idx" ON "Booking"("eventId", "status");

-- AddForeignKey
ALTER TABLE "EventChangeHistory" ADD CONSTRAINT "EventChangeHistory_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventChangeHistory" ADD CONSTRAINT "EventChangeHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "Event"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Booking" ADD CONSTRAINT "Booking_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Custom CHECK constraints: Event bounds
ALTER TABLE "Event"
  ADD CONSTRAINT "chk_event_price_bounds"
    CHECK ("ticketPricePaise" >= 0 AND "ticketPricePaise" <= 10000000),
  ADD CONSTRAINT "chk_event_total_seats_bounds"
    CHECK ("totalSeats" >= 0 AND "totalSeats" <= 100000),
  ADD CONSTRAINT "chk_event_seats_available_bounds"
    CHECK ("seatsAvailable" >= 0 AND "seatsAvailable" <= "totalSeats");

-- Custom CHECK constraints: Booking bounds, price math, and cancellation state consistency
ALTER TABLE "Booking"
  ADD CONSTRAINT "chk_booking_tickets_bounds"
    CHECK ("tickets" >= 1 AND "tickets" <= 200),
  ADD CONSTRAINT "chk_booking_price_bounds"
    CHECK ("unitPricePaise" >= 0 AND "unitPricePaise" <= 10000000),
  ADD CONSTRAINT "chk_booking_total_math"
    CHECK ("totalPricePaise" >= 0 AND "totalPricePaise" = "unitPricePaise" * "tickets"),
  ADD CONSTRAINT "chk_booking_cancellation_state"
    CHECK (
      ("status" = 'CONFIRMED' AND "cancelledAt" IS NULL AND "cancellationReason" IS NULL AND "cancelledById" IS NULL)
      OR
      ("status" = 'CANCELLED' AND "cancelledAt" IS NOT NULL AND "cancellationReason" IS NOT NULL AND "cancelledById" IS NOT NULL)
    );

