CREATE TABLE "telegram_messages" (
	"chat_id" text NOT NULL,
	"message_id" integer NOT NULL,
	"created_at" text NOT NULL
);
--> statement-breakpoint
CREATE INDEX "tg_chat_idx" ON "telegram_messages" USING btree ("chat_id");