CREATE TABLE `space_members` (
	`uri` text PRIMARY KEY,
	`space` text NOT NULL,
	`did` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `space_members_did_idx` ON `space_members` (`did`,`space`);