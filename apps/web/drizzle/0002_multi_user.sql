CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"persona" text,
	"about" text,
	"telegram_chat_id" text,
	"created_at" text NOT NULL,
	CONSTRAINT "users_telegram_chat_id_unique" UNIQUE("telegram_chat_id")
);
--> statement-breakpoint
INSERT INTO "users" ("id","name","persona","about","telegram_chat_id","created_at") VALUES ('usr_default','You',NULL,'Default user for the extension and rows saved before multi-user support.',NULL,'2026-12-05T00:00:00.000Z') ON CONFLICT DO NOTHING;--> statement-breakpoint
ALTER TABLE "captures" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "feedback" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "insights" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "missions" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "notifications" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_memory" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD COLUMN "user_id" text DEFAULT 'usr_default' NOT NULL;--> statement-breakpoint
ALTER TABLE "captures" ADD CONSTRAINT "captures_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "feedback" ADD CONSTRAINT "feedback_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insights" ADD CONSTRAINT "insights_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "missions" ADD CONSTRAINT "missions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_memory" ADD CONSTRAINT "user_memory_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_preferences" ADD CONSTRAINT "user_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;