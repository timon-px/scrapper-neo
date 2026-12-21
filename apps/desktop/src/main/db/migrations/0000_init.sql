CREATE TABLE `filter_rules` (
	`id` text PRIMARY KEY NOT NULL,
	`list` text NOT NULL,
	`value` text NOT NULL,
	`enabled` integer DEFAULT 1 NOT NULL,
	`builtin` integer DEFAULT 0 NOT NULL,
	`note` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "filter_rules_list" CHECK("filter_rules"."list" IN ('element_selector','src_keyword','inline_keyword')),
	CONSTRAINT "filter_rules_value" CHECK(length("filter_rules"."value") BETWEEN 1 AND 500)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `filter_rules_list_value_unique` ON `filter_rules` (`list`,`value`);--> statement-breakpoint
CREATE TABLE `job_assets` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`url` text NOT NULL,
	`type` text NOT NULL,
	`local_path` text,
	`status` text NOT NULL,
	`http_status` integer,
	`bytes` integer,
	`content_type` text,
	`error` text,
	`attempts` integer DEFAULT 0 NOT NULL,
	`referenced_by` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "job_assets_type" CHECK("job_assets"."type" IN ('stylesheet','script','image','font','video','audio','asset')),
	CONSTRAINT "job_assets_status" CHECK("job_assets"."status" IN ('pending','downloaded','failed','skipped'))
);
--> statement-breakpoint
CREATE INDEX `idx_assets_job_status` ON `job_assets` (`job_id`,`status`);--> statement-breakpoint
CREATE UNIQUE INDEX `job_assets_job_id_url_unique` ON `job_assets` (`job_id`,`url`);--> statement-breakpoint
CREATE TABLE `job_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`job_id` text NOT NULL,
	`ts` integer NOT NULL,
	`level` text NOT NULL,
	`message` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "job_logs_level" CHECK("job_logs"."level" IN ('debug','info','warn','error'))
);
--> statement-breakpoint
CREATE INDEX `idx_logs_job` ON `job_logs` (`job_id`,`id`);--> statement-breakpoint
CREATE TABLE `job_outputs` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text NOT NULL,
	`kind` text NOT NULL,
	`ordinal` integer NOT NULL,
	`path` text NOT NULL,
	`source` text NOT NULL,
	`status` text NOT NULL,
	`bytes` integer,
	`http_status` integer,
	`error` text,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "job_outputs_kind" CHECK("job_outputs"."kind" IN ('page','uniqueized')),
	CONSTRAINT "job_outputs_status" CHECK("job_outputs"."status" IN ('ok','failed','skipped'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `job_outputs_job_id_kind_ordinal_unique` ON `job_outputs` (`job_id`,`kind`,`ordinal`);--> statement-breakpoint
CREATE TABLE `jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`mode` text,
	`status` text NOT NULL,
	`title` text NOT NULL,
	`input_json` text NOT NULL,
	`options_json` text NOT NULL,
	`output_dir` text,
	`summary_json` text,
	`error_code` text,
	`error_message` text,
	`parent_job_id` text,
	`preset_id` text,
	`created_at` integer NOT NULL,
	`started_at` integer,
	`finished_at` integer,
	FOREIGN KEY (`parent_job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`preset_id`) REFERENCES `presets`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "jobs_type" CHECK("jobs"."type" IN ('scrape','uniqueize')),
	CONSTRAINT "jobs_mode" CHECK("jobs"."mode" IN ('static','interactive')),
	CONSTRAINT "jobs_status" CHECK("jobs"."status" IN ('queued','awaiting_capture','running','succeeded','partial','failed','cancelled'))
);
--> statement-breakpoint
CREATE INDEX `idx_jobs_created` ON `jobs` ("created_at" DESC);--> statement-breakpoint
CREATE INDEX `idx_jobs_type_stat` ON `jobs` (`type`,`status`);--> statement-breakpoint
CREATE TABLE `presets` (
	`id` text PRIMARY KEY NOT NULL,
	`type` text NOT NULL,
	`name` text NOT NULL,
	`options_json` text NOT NULL,
	`is_default` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "presets_type" CHECK("presets"."type" IN ('scrape','uniqueize')),
	CONSTRAINT "presets_name" CHECK(length("presets"."name") BETWEEN 1 AND 60),
	CONSTRAINT "presets_default" CHECK("presets"."is_default" IN (0,1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `presets_type_name_unique` ON `presets` (`type`,`name`);--> statement-breakpoint
CREATE TABLE `settings` (
	`key` text PRIMARY KEY NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` integer NOT NULL
);
