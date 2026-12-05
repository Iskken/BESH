CREATE TABLE "chat_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"channel" text NOT NULL,
	"role" text NOT NULL,
	"text" text NOT NULL,
	"telegram_message_id" integer,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "item_priorities" (
	"mission_id" text PRIMARY KEY NOT NULL,
	"bucket" text NOT NULL,
	"reason" text NOT NULL,
	"deadline" text,
	"set_by" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_memory" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"content" text NOT NULL,
	"remind_at" text,
	"mission_id" text,
	"source" text NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" text NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_preferences" (
	"id" text PRIMARY KEY NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"direction" text NOT NULL,
	"strength" double precision NOT NULL,
	"evidence" jsonb NOT NULL,
	"updated_at" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notifications" ALTER COLUMN "mission_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "item_priorities" ADD CONSTRAINT "item_priorities_mission_id_missions_id_fk" FOREIGN KEY ("mission_id") REFERENCES "public"."missions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_created_idx" ON "chat_messages" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "memory_status_idx" ON "user_memory" USING btree ("status");--> statement-breakpoint
CREATE INDEX "pref_key_value_idx" ON "user_preferences" USING btree ("key","value");