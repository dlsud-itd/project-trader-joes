CREATE TYPE "public"."offer_recommendation_status" AS ENUM('pending', 'approved', 'not_approved', 'withdrawn');--> statement-breakpoint
CREATE TABLE "offer_recommendations" (
	"id" serial PRIMARY KEY NOT NULL,
	"application_id" integer NOT NULL,
	"recommended_by" integer,
	"note" text NOT NULL,
	"status" "offer_recommendation_status" DEFAULT 'pending' NOT NULL,
	"decided_by" integer,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "offer_recommendations" ADD CONSTRAINT "offer_recommendations_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_recommendations" ADD CONSTRAINT "offer_recommendations_recommended_by_users_id_fk" FOREIGN KEY ("recommended_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "offer_recommendations" ADD CONSTRAINT "offer_recommendations_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "offer_recommendations_application_idx" ON "offer_recommendations" USING btree ("application_id");--> statement-breakpoint
CREATE UNIQUE INDEX "offer_recommendations_one_pending_idx" ON "offer_recommendations" USING btree ("application_id") WHERE "offer_recommendations"."status" = 'pending';