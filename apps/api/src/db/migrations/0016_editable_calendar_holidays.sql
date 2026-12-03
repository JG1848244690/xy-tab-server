ALTER TABLE "todos" ADD COLUMN "holiday_key" varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX "todos_user_holiday_idx" ON "todos" USING btree ("user_id","holiday_key");--> statement-breakpoint
ALTER TABLE "todos" ADD CONSTRAINT "todos_holiday_date_check" CHECK ("todos"."holiday_key" is null or (
            "todos"."all_day" and "todos"."start_date" = "todos"."end_date" and "todos"."start_date" = split_part("todos"."holiday_key", ':', 1)::date
        ));