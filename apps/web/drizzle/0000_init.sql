CREATE TABLE `captures` (
	`id` text PRIMARY KEY NOT NULL,
	`url` text NOT NULL,
	`canonical_url` text NOT NULL,
	`title` text NOT NULL,
	`brand` text,
	`model` text,
	`gtin` text,
	`image_url` text,
	`price` integer,
	`currency` text,
	`raw_comment` text,
	`extraction` text NOT NULL,
	`idempotency_key` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `captures_idempotency_key_unique` ON `captures` (`idempotency_key`);--> statement-breakpoint
CREATE TABLE `feedback` (
	`id` text PRIMARY KEY NOT NULL,
	`mission_id` text,
	`recommendation_id` text,
	`insight_id` text,
	`action` text NOT NULL,
	`payload` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `insights` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`mission_ids` text NOT NULL,
	`offer_id` text,
	`rationale` text NOT NULL,
	`assumption` text NOT NULL,
	`confirm_question` text,
	`verified` integer NOT NULL,
	`status` text NOT NULL,
	`answer` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `llm_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`prompt_name` text NOT NULL,
	`prompt_version` text NOT NULL,
	`model` text NOT NULL,
	`response` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `missions` (
	`id` text PRIMARY KEY NOT NULL,
	`capture_id` text NOT NULL,
	`state` text NOT NULL,
	`research_status` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`intent` text,
	`intent_revision` integer,
	`priority` integer,
	`resolution` text,
	`paid_amount` integer,
	`alternatives_opt_in` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`capture_id`) REFERENCES `captures`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` text PRIMARY KEY NOT NULL,
	`mission_id` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`channel` text NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`state` text NOT NULL,
	`offer_id` text,
	`price` integer,
	`created_at` text NOT NULL,
	`sent_at` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notifications_dedupe_key_unique` ON `notifications` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `offers` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`brand` text,
	`model` text,
	`gtin` text,
	`category` text NOT NULL,
	`capabilities` text NOT NULL,
	`specs` text NOT NULL,
	`retailer` text NOT NULL,
	`url` text NOT NULL,
	`condition` text NOT NULL,
	`source` text NOT NULL,
	`image_url` text,
	`notes` text
);
--> statement-breakpoint
CREATE TABLE `price_observations` (
	`id` text PRIMARY KEY NOT NULL,
	`offer_id` text NOT NULL,
	`price` integer NOT NULL,
	`shipping` integer,
	`in_stock` integer,
	`observed_at` text NOT NULL,
	`source` text NOT NULL,
	`seq` integer NOT NULL,
	FOREIGN KEY (`offer_id`) REFERENCES `offers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `obs_offer_idx` ON `price_observations` (`offer_id`);--> statement-breakpoint
CREATE TABLE `recommendations` (
	`id` text PRIMARY KEY NOT NULL,
	`mission_id` text NOT NULL,
	`mission_revision` integer NOT NULL,
	`type` text NOT NULL,
	`primary_offer_id` text,
	`exact_offer_ids` text NOT NULL,
	`alternative_offer_ids` text NOT NULL,
	`headline` text DEFAULT '' NOT NULL,
	`rationale` text NOT NULL,
	`assumptions` text NOT NULL,
	`ranking` text NOT NULL,
	`fallback_used` text NOT NULL,
	`cool_off_until` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`mission_id`) REFERENCES `missions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `rec_mission_idx` ON `recommendations` (`mission_id`);--> statement-breakpoint
CREATE TABLE `requirements` (
	`id` text PRIMARY KEY NOT NULL,
	`mission_id` text NOT NULL,
	`key` text NOT NULL,
	`value` text NOT NULL,
	`hard` integer NOT NULL,
	`source` text NOT NULL,
	`confidence` real NOT NULL,
	FOREIGN KEY (`mission_id`) REFERENCES `missions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `requirements_mission_idx` ON `requirements` (`mission_id`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
