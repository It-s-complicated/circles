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
--> statement-breakpoint
-- Nothing says which PDS the public records came from. They are read again at the next start.
DELETE FROM `circles` WHERE `group_uri` LIKE 'at://%';
--> statement-breakpoint
DELETE FROM `threads` WHERE `uri` LIKE 'at://%';
--> statement-breakpoint
DELETE FROM `posts` WHERE `uri` LIKE 'at://%';
--> statement-breakpoint
DELETE FROM `votes` WHERE `uri` LIKE 'at://%';
--> statement-breakpoint
DELETE FROM `memberships` WHERE `uri` LIKE 'at://%';
--> statement-breakpoint
DELETE FROM `overrides` WHERE `uri` LIKE 'at://%';
