CREATE TABLE "captures" (
	"id" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"canonical_url" text NOT NULL,
	"title" text NOT NULL,
	"brand" text,
	"model" text,
	"gtin" text,
	"image_url" text,
	"price" integer,
	"currency" text,
	"raw_comment" text,
	"details" jsonb,
	"extraction" jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" text NOT NULL,
	CONSTRAINT "captures_idempotency_key_unique" UNIQUE("idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "feedback" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text,
	"recommendation_id" text,
	"insight_id" text,
	"action" text NOT NULL,
	"payload" jsonb,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "insights" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"mission_ids" jsonb NOT NULL,
	"offer_id" text,
	"rationale" text NOT NULL,
	"assumption" text NOT NULL,
	"confirm_question" text,
	"verified" boolean NOT NULL,
	"status" text NOT NULL,
	"answer" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "llm_cache" (
	"key" text PRIMARY KEY NOT NULL,
	"prompt_name" text NOT NULL,
	"prompt_version" text NOT NULL,
	"model" text NOT NULL,
	"response" jsonb NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "missions" (
	"id" text PRIMARY KEY NOT NULL,
	"capture_id" text NOT NULL,
	"state" text NOT NULL,
	"research_status" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"intent" jsonb,
	"intent_revision" integer,
	"priority" integer,
	"resolution" text,
	"paid_amount" integer,
	"alternatives_opt_in" boolean DEFAULT false NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"channel" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"state" text NOT NULL,
	"offer_id" text,
	"price" integer,
	"created_at" text NOT NULL,
	"sent_at" text,
	CONSTRAINT "notifications_dedupe_key_unique" UNIQUE("dedupe_key")
);
--> statement-breakpoint
CREATE TABLE "offers" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"brand" text,
	"model" text,
	"gtin" text,
	"category" text NOT NULL,
	"capabilities" jsonb NOT NULL,
	"specs" jsonb NOT NULL,
	"retailer" text NOT NULL,
	"url" text NOT NULL,
	"condition" text NOT NULL,
	"source" text NOT NULL,
	"image_url" text,
	"notes" text
);
--> statement-breakpoint
CREATE TABLE "price_observations" (
	"id" text PRIMARY KEY NOT NULL,
	"offer_id" text NOT NULL,
	"price" integer NOT NULL,
	"shipping" integer,
	"in_stock" boolean,
	"observed_at" text NOT NULL,
	"source" text NOT NULL,
	"seq" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "recommendations" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text NOT NULL,
	"mission_revision" integer NOT NULL,
	"type" text NOT NULL,
	"primary_offer_id" text,
	"exact_offer_ids" jsonb NOT NULL,
	"alternative_offer_ids" jsonb NOT NULL,
	"headline" text DEFAULT '' NOT NULL,
	"rationale" text NOT NULL,
	"assumptions" jsonb NOT NULL,
	"ranking" jsonb NOT NULL,
	"fallback_used" jsonb NOT NULL,
	"cool_off_until" text,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "requirements" (
	"id" text PRIMARY KEY NOT NULL,
	"mission_id" text NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"hard" boolean NOT NULL,
	"source" text NOT NULL,
	"confidence" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_capture_id_captures_id_fk" FOREIGN KEY ("capture_id") REFERENCES "public"."captures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "price_observations" ADD CONSTRAINT "price_observations_offer_id_offers_id_fk" FOREIGN KEY ("offer_id") REFERENCES "public"."offers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirements" ADD CONSTRAINT "requirements_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "obs_offer_idx" ON "price_observations" USING btree ("offer_id");--> statement-breakpoint
CREATE INDEX "rec_mission_idx" ON "recommendations" USING btree ("mission_id");--> statement-breakpoint
CREATE INDEX "requirements_mission_idx" ON "requirements" USING btree ("mission_id");