CREATE TYPE "public"."application_event_type" AS ENUM('applied', 'stage_changed', 'interview_scheduled', 'interview_rescheduled', 'interview_cancelled', 'offer_recommended', 'recommendation_withdrawn', 'recommendation_approved', 'recommendation_not_approved', 'offer_accepted', 'offer_declined', 'applicant_message');--> statement-breakpoint
CREATE TABLE "application_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"application_id" integer NOT NULL,
	"type" "application_event_type" NOT NULL,
	"actor_id" integer,
	"actor_name" varchar(210),
	"from_stage" "kanban_stage",
	"to_stage" "kanban_stage",
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_application_id_applications_id_fk" FOREIGN KEY ("application_id") REFERENCES "public"."applications"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "application_events" ADD CONSTRAINT "application_events_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "application_events_application_idx" ON "application_events" USING btree ("application_id");