CREATE TABLE "serp_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"engine" text NOT NULL,
	"response" jsonb NOT NULL,
	"fetched_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "serp_usage" (
	"month" text PRIMARY KEY NOT NULL,
	"calls" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tracked_offers" (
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
CREATE TABLE "unverified_offers" (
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
ALTER TABLE "missions" ADD COLUMN "live_searched_at" text;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "tracking" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "track_config" jsonb;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "canonical_url" text;--> statement-breakpoint
ALTER TABLE "offers" ADD COLUMN "variant" jsonb;--> statement-breakpoint
ALTER TABLE "tracked_offers" ADD CONSTRAINT "tracked_offers_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracked_offers" ADD CONSTRAINT "tracked_offers_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "unverified_offers" ADD CONSTRAINT "unverified_offers_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tracked_mission_offer_idx" ON "tracked_offers" USING btree ("mission_id","offer_id");--> statement-breakpoint
CREATE INDEX "tracked_next_check_idx" ON "tracked_offers" USING btree ("next_check_at");--> statement-breakpoint
CREATE UNIQUE INDEX "unverified_mission_url_idx" ON "unverified_offers" USING btree ("mission_id","url");