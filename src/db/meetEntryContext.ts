import { db } from './db';
import type { EntryContext } from './meetRules';
export async function loadEntryContext(meetId: number): Promise<EntryContext | undefined> {
  const meet = await db.meets.get(meetId);
  if (!meet) return undefined;
  const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
  const entries = await db.entries.where('eventId').anyOf(events.map((row) => row.id!)).toArray();
  const [students,classes,enrollments] = await Promise.all([db.students.toArray(),db.classes.toArray(),db.enrollments.toArray()]);
  return {meet,events,entries,students,classes,enrollments};
}
