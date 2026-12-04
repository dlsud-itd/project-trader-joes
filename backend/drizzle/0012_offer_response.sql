CREATE TYPE "public"."offer_response" AS ENUM('accepted', 'declined');--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "offer_response" "offer_response";--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "offer_responded_at" timestamp with time zone;