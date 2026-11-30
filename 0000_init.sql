CREATE TABLE `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`user_id` text,
	`detail` text NOT NULL,
	`entity` text,
	`entity_id` text,
	`before` text,
	`after` text
);
--> statement-breakpoint
CREATE TABLE `auth_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `cycles` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`quantity` real NOT NULL,
	`total_cost` real NOT NULL,
	`status` text NOT NULL,
	`servings` integer,
	`source` text,
	`recorded_servings` integer,
	`saved_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`source_id` text NOT NULL,
	`source_type` text NOT NULL,
	`group_id` text NOT NULL,
	`group_name` text NOT NULL,
	`old_cost` real NOT NULL,
	`new_cost` real NOT NULL,
	`status` text NOT NULL,
	`date` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `dining_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`zone` text DEFAULT 'Sala' NOT NULL,
	`shape` text DEFAULT 'rect' NOT NULL,
	`combinable` integer DEFAULT true NOT NULL,
	`x` real DEFAULT 16 NOT NULL,
	`y` real DEFAULT 16 NOT NULL,
	`w` real DEFAULT 108 NOT NULL,
	`h` real DEFAULT 79 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`recipe_id` text NOT NULL,
	`recipe_name` text NOT NULL,
	`qty` integer NOT NULL,
	`sale_price_cents` integer,
	`snapshot_per` real,
	`group_ids_snapshot` text NOT NULL,
	`saved_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `expenses` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`supplier` text NOT NULL,
	`category` text NOT NULL,
	`base_cents` integer NOT NULL,
	`tax_cents` integer NOT NULL,
	`due_date` text DEFAULT '' NOT NULL,
	`invoice` text DEFAULT '' NOT NULL,
	`doc_name` text DEFAULT '' NOT NULL,
	`doc_hash` text DEFAULT '' NOT NULL,
	`paid` integer DEFAULT false NOT NULL,
	`paid_at` text
);
--> statement-breakpoint
CREATE TABLE `files` (
	`sha256` text PRIMARY KEY NOT NULL,
	`path` text NOT NULL,
	`thumb_path` text,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`original_name` text NOT NULL,
	`uploaded_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`category` text DEFAULT '' NOT NULL,
	`price_cents` integer NOT NULL,
	`tax_bp` integer DEFAULT 0 NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`tpv_code` text DEFAULT '' NOT NULL,
	`recipe_id` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`visible_web` integer DEFAULT true NOT NULL,
	`allergens` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `periods` (
	`id` text PRIMARY KEY NOT NULL,
	`group_id` text NOT NULL,
	`month` text NOT NULL,
	`opening` real NOT NULL,
	`opening_value_cents` integer NOT NULL,
	`ending` real NOT NULL,
	`other` real NOT NULL,
	`purchased` real NOT NULL,
	`purchased_cost` real NOT NULL,
	`consumed` real NOT NULL,
	`servings` integer NOT NULL,
	`recorded_servings` integer NOT NULL,
	`total_cost` real NOT NULL,
	`source` text NOT NULL,
	`saved_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`unit` text NOT NULL,
	`merma` real DEFAULT 0 NOT NULL,
	`default_qty` real DEFAULT 0 NOT NULL,
	`min_qty` real DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE `purchases` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`qty` real NOT NULL,
	`unit` text NOT NULL,
	`qty_base` real NOT NULL,
	`price_cents` integer NOT NULL,
	`tax_bp` integer DEFAULT 0 NOT NULL,
	`price_mode` text NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`saved_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `purchases_product_idx` ON `purchases` (`product_id`);--> statement-breakpoint
CREATE TABLE `recipes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`servings` integer NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`ingredients` text NOT NULL,
	`group_ids` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `reservations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`party` integer NOT NULL,
	`date` text NOT NULL,
	`time` text NOT NULL,
	`duration` integer NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`table_ids` text NOT NULL,
	`request_id` text,
	`anonymized_at` text,
	`created_at` text NOT NULL,
	`updated_at` text
);
--> statement-breakpoint
CREATE INDEX `reservations_date_idx` ON `reservations` (`date`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `shared_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`product_id` text NOT NULL,
	`type` text NOT NULL,
	`quantity` real NOT NULL,
	`servings` integer NOT NULL,
	`description` text DEFAULT '' NOT NULL,
	`standard_override` real,
	`standard_usage_per_serving` real
);
--> statement-breakpoint
CREATE TABLE `stock_adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`delta` real NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`date` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `table_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`table_name` text NOT NULL,
	`table_zone` text NOT NULL,
	`status` text NOT NULL,
	`date` text NOT NULL,
	`covers` integer NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`opened_at` text NOT NULL,
	`closed_at` text,
	`lines` text NOT NULL,
	`catalog_snapshot` text NOT NULL,
	`catalog_captured_at` text NOT NULL,
	`catalog_legacy` integer DEFAULT false NOT NULL,
	`covers_history` text NOT NULL,
	`payments` text,
	`fiscal_request` text,
	`total_snapshot_cents` integer
);
--> statement-breakpoint
CREATE INDEX `table_sessions_table_idx` ON `table_sessions` (`table_id`,`status`);--> statement-breakpoint
CREATE TABLE `tpv_imports` (
	`id` text PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`hash` text NOT NULL,
	`file_name` text NOT NULL,
	`photo_hash` text DEFAULT '' NOT NULL,
	`declared_cents` integer DEFAULT 0 NOT NULL,
	`totals` text NOT NULL,
	`items` text NOT NULL,
	`status` text NOT NULL,
	`supersedes_ids` text NOT NULL,
	`reviewed_at` text,
	`review_note` text,
	`saved_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tpv_imports_hash_idx` ON `tpv_imports` (`hash`);--> statement-breakpoint
CREATE TABLE `tpv_links` (
	`code` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`password_hash` text NOT NULL,
	`role` text DEFAULT 'staff' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE TABLE `web_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`first_name` text NOT NULL,
	`last_name` text NOT NULL,
	`phone` text NOT NULL,
	`email` text NOT NULL,
	`party` integer NOT NULL,
	`date` text NOT NULL,
	`time` text NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`created_at` text NOT NULL,
	`responded_at` text,
	`reply_message` text,
	`offer_message` text,
	`offer_date` text,
	`offer_time` text,
	`offer_table_ids` text,
	`offer_expires_at` text,
	`token` text,
	`reservation_id` text,
	`table_ids` text,
	`accepted_at` text,
	`history` text NOT NULL
);
