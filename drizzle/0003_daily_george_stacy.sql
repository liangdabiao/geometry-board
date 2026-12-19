CREATE TABLE `points_config` (
	`key` text PRIMARY KEY NOT NULL,
	`value` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `points_ledger` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`userId` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`day` text NOT NULL,
	`description` text,
	`createdAt` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `points_ledger_earn_unique` ON `points_ledger` (`userId`,`reason`,`day`) WHERE reason IN ('register_bonus', 'daily_login');
-- seed default points rules
INSERT OR IGNORE INTO `points_config` (`key`, `value`) VALUES ('register_bonus', 100), ('daily_login', 10);
