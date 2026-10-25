import { sqliteTable, text } from "drizzle-orm/sqlite-core";

export const promptSkills = sqliteTable("prompt_skills", {
  key: text("key").primaryKey(),
  content: text("content").notNull(),
  updatedAt: text("updated_at").notNull(),
});
