CREATE TABLE "suggestions" (
  "id" text PRIMARY KEY NOT NULL,
  "category" text NOT NULL,
  "subject" text NOT NULL,
  "details" text NOT NULL,
  "status" text DEFAULT 'New' NOT NULL,
  "resolution_note" text,
  "reviewed_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "suggestions_created_idx" ON "suggestions" ("created_at" DESC);
