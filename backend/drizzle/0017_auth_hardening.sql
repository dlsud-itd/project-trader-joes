ALTER TABLE "users" ADD COLUMN "email_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "token_version" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Accounts made before email confirmation existed count as confirmed, so
-- nobody who can sign in today is locked out of applying.
UPDATE "users" SET "email_verified_at" = "created_at" WHERE "email_verified_at" IS NULL;