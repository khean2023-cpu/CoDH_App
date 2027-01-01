CREATE TABLE "duty_schedules" (
  "id" text PRIMARY KEY NOT NULL,
  "department" text NOT NULL,
  "month" text NOT NULL,
  "uploaded_by" text NOT NULL,
  "file_name" text NOT NULL,
  "content_type" text NOT NULL,
  "size" integer NOT NULL,
  "blob_key" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "duty_schedules_department_month_unique" UNIQUE ("department", "month")
);
--> statement-breakpoint
CREATE INDEX "duty_schedules_month_idx" ON "duty_schedules" ("month");
