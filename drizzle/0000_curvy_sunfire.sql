CREATE TABLE `progress` (
	`user_id` text NOT NULL,
	`assignment_id` integer NOT NULL,
	`checked` integer DEFAULT false NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`user_id`, `assignment_id`),
	FOREIGN KEY (`user_id`) REFERENCES `readers`(`user_id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `readers` (
	`user_id` text PRIMARY KEY NOT NULL,
	`created_at` integer NOT NULL
);
