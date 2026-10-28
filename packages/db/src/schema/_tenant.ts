import { uuid } from "drizzle-orm/pg-core";
import { organizations } from "./auth";

/** Every tenant-owned table includes this column; scopedDb() filters on it. */
export const organizationId = () =>
  uuid("organization_id")
    .notNull()
    .references(() => organizations.id, { onDelete: "cascade" });
