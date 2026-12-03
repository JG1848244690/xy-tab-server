CREATE TYPE "public"."todo_countdown" AS ENUM('normal', 'countdown', 'pinned');--> statement-breakpoint
ALTER TABLE "todos" ADD COLUMN "countdown" "todo_countdown" DEFAULT 'normal' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "todos_one_pinned_countdown_idx" ON "todos" USING btree ("user_id") WHERE "todos"."countdown" = 'pinned';