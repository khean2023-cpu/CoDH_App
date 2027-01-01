ALTER TABLE "announcements"
ADD COLUMN "expires_at" timestamp with time zone;
--> statement-breakpoint
CREATE INDEX "announcements_expiration_idx" ON "announcements" ("expires_at");
