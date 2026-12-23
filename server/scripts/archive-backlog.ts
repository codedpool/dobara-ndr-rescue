/**
 * Closes polled conversations nobody ever answered, in bulk. For the sandbox's own backlog: its customers are
 * made up, so each would otherwise get two messages and then sit in "Needs a person" for good.
 *
 *   npm run archive-backlog            shows what it would close
 *   npm run archive-backlog -- --apply closes them
 *   npm run archive-backlog -- --undo  opens them again
 *
 * Only the status and outcome change (messages, history and the reminder time stay), which is what makes --undo exact.
 */
import { sql } from "drizzle-orm";
import { connect } from "../src/db/index.js";

const { db, close } = connect();
const apply = process.argv.includes("--apply");
const undo = process.argv.includes("--undo");

const target = undo
  ? sql`source = 'poller' and outcome = 'archived'`
  : sql`source = 'poller' and status = 'active' and mode = 'bot' and last_customer_at is null and outcome is null`;

const [count] = await db.execute<{ n: number; contacted: number }>(
  sql`select count(*)::int n, (count(*) filter (where first_contact_at is not null))::int contacted from conversations where ${target}`,
);
console.log(`${count!.n} conversations match (${count!.contacted} already messaged).`);

if (apply || undo) {
  const done = await db.execute(sql`
    with hit as (
      update conversations set status = ${undo ? "active" : "closed"}, outcome = ${undo ? null : "archived"}, updated_at = now()
      where ${target} returning id, awb
    )
    insert into timeline_events (awb, conversation_id, type, detail)
    select awb, id, ${undo ? "unarchived" : "archived"}, '{"why":"sandbox backlog, never answered"}'::jsonb from hit returning id`);
  console.log(`${undo ? "Reopened" : "Archived"} ${done.length}.`);
} else {
  console.log("Dry run. Add --apply to close them.");
}
await close();
