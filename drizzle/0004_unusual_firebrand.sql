CREATE TABLE `drawings` (
	`id` text PRIMARY KEY NOT NULL,
	`userId` text NOT NULL,
	`title` text DEFAULT '未命名作品' NOT NULL,
	`ggb_data` text NOT NULL,
	`thumb` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`userId`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `drawings_user_idx` ON `drawings` (`userId`,`updated_at`);