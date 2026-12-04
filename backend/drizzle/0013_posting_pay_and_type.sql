CREATE TYPE "public"."employment_type" AS ENUM('Full-time', 'Part-time', 'Contract', 'Internship');--> statement-breakpoint
CREATE TYPE "public"."work_setup" AS ENUM('On-site', 'Hybrid', 'Remote');--> statement-breakpoint
ALTER TABLE "job_postings" ADD COLUMN "salary_min" integer;--> statement-breakpoint
ALTER TABLE "job_postings" ADD COLUMN "salary_max" integer;--> statement-breakpoint
ALTER TABLE "job_postings" ADD COLUMN "employment_type" "employment_type";--> statement-breakpoint
ALTER TABLE "job_postings" ADD COLUMN "work_setup" "work_setup";--> statement-breakpoint
ALTER TABLE "job_postings" ADD CONSTRAINT "job_postings_salary_check" CHECK ("job_postings"."salary_min" IS NULL OR "job_postings"."salary_max" IS NULL OR "job_postings"."salary_max" >= "job_postings"."salary_min");