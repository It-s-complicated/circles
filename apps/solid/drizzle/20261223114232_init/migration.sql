CREATE TABLE `circles` (
	`uri` text PRIMARY KEY,
	`group_uri` text NOT NULL,
	`owner_did` text NOT NULL,
	`key` text NOT NULL,
	`private` integer NOT NULL,
	`name` text NOT NULL,
	`description` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `handles` (
	`did` text PRIMARY KEY,
	`handle` text NOT NULL,
	`resolved_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `memberships` (
	`uri` text PRIMARY KEY,
	`circle_uri` text NOT NULL,
	`did` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_sessions` (
	`did` text PRIMARY KEY,
	`value` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `oauth_states` (
	`key` text PRIMARY KEY,
	`value` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `overrides` (
	`uri` text PRIMARY KEY,
	`subject` text NOT NULL,
	`author_did` text NOT NULL,
	`action` text NOT NULL,
	`title` text,
	`until` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `posts` (
	`uri` text PRIMARY KEY,
	`thread_uri` text NOT NULL,
	`reply_to` text,
	`author_did` text NOT NULL,
	`text` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `public_cursor` (
	`id` integer PRIMARY KEY,
	`cursor` integer NOT NULL,
	`saved_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`token_hash` text PRIMARY KEY,
	`did` text NOT NULL,
	`kind` text NOT NULL,
	`expires_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `space_hints` (
	`did` text NOT NULL,
	`space` text NOT NULL,
	CONSTRAINT `space_hints_pk` PRIMARY KEY(`did`, `space`)
);
--> statement-breakpoint
CREATE TABLE `space_repos` (
	`space` text NOT NULL,
	`did` text NOT NULL,
	`rev` text NOT NULL,
	CONSTRAINT `space_repos_pk` PRIMARY KEY(`space`, `did`)
);
--> statement-breakpoint
CREATE TABLE `spaces` (
	`uri` text PRIMARY KEY,
	`revision` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `threads` (
	`uri` text PRIMARY KEY,
	`circle_uri` text NOT NULL,
	`author_did` text NOT NULL,
	`title` text NOT NULL,
	`published_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `votes` (
	`uri` text PRIMARY KEY,
	`subject` text NOT NULL,
	`voter_did` text NOT NULL,
	`direction` integer NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `circles_owner_key_idx` ON `circles` (`owner_did`,`key`);--> statement-breakpoint
CREATE INDEX `memberships_circle_idx` ON `memberships` (`circle_uri`);--> statement-breakpoint
CREATE INDEX `memberships_did_idx` ON `memberships` (`did`);--> statement-breakpoint
CREATE INDEX `overrides_subject_idx` ON `overrides` (`subject`);--> statement-breakpoint
CREATE INDEX `posts_thread_idx` ON `posts` (`thread_uri`,`created_at`);--> statement-breakpoint
CREATE INDEX `threads_circle_idx` ON `threads` (`circle_uri`,`published_at`);--> statement-breakpoint
CREATE INDEX `votes_subject_idx` ON `votes` (`subject`,`voter_did`);