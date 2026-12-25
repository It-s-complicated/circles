CREATE TABLE `public_cursors` (
	`pds` text PRIMARY KEY,
	`cursor` integer NOT NULL,
	`saved_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `public_repos` (
	`did` text PRIMARY KEY,
	`pds` text NOT NULL
);
--> statement-breakpoint
DROP TABLE `public_cursor`;