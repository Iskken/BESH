-- Idempotent: production ran these as 0006_live_tracking before main's 0006 (Telegram sign-in) landed; databases from either branch upgrade cleanly.
CREATE TABLE IF NOT EXISTS "serp_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"engine" text NOT NULL,
	"response" jsonb NOT NULL,
	"fetched_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "serp_usage" (
	"month" text PRIMARY KEY NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "tracked_offers" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text NOT NULL,
	"offer_id" text NOT NULL,
	"role" text NOT NULL,
	"match_confidence" text,
	"status" text DEFAULT 'ok' NOT NULL,
	"last_checked_at" text,
	"next_check_at" text NOT NULL,
	"fail_count" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"etag" text,
	"last_modified" text,
	"claimed_until" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "unverified_offers" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text NOT NULL,
	"store" text NOT NULL,
	"title" text NOT NULL,
	"url" text NOT NULL,
	"serp_price" integer,
	"reason" text NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "live_searched_at" text;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "tracking" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN IF NOT EXISTS "track_config" jsonb;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "canonical_url" text;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN IF NOT EXISTS "variant" jsonb;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tracked_offers_mission_id_missions_id_fk') THEN ALTER TABLE "tracked_offers" ADD CONSTRAINT "tracked_offers_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'tracked_offers_offer_id_offers_id_fk') THEN ALTER TABLE "tracked_offers" ADD CONSTRAINT "tracked_offers_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action; END IF; END $$;--> statement-breakpoint
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unverified_offers_mission_id_missions_id_fk') THEN ALTER TABLE "unverified_offers" ADD CONSTRAINT "unverified_offers_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action; END IF; END $$;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "tracked_mission_offer_idx" ON "tracked_offers" USING btree ("mission_id","offer_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "tracked_next_check_idx" ON "tracked_offers" USING btree ("next_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "unverified_mission_url_idx" ON "unverified_offers" USING btree ("mission_id","url");