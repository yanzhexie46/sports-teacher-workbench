import { db } from './db';
import { recalcEventPoints } from './meets';
import { NINE_POINTS, validateScoring, type ScoringSettings } from './meetScoring';
export async function applyScoring(meetId: number, ids: number[], settings: ScoringSettings): Promise<number> {
  validateScoring(settings);
  const table = settings.pointsTable ?? NINE_POINTS;
  const normalized: ScoringSettings = {pointsTable:[...table],placesAwarded:settings.placesAwarded ?? table.length,teamMultiplier:settings.teamMultiplier ?? 1};
  const unique = [...new Set(ids)];
  if (!unique.length) throw new Error('请先勾选项目');
  return db.transaction('rw',db.meetEvents,db.results,async () => {
    const events = await db.meetEvents.bulkGet(unique);
    if (events.some((event) => !event || event.meetId !== meetId)) throw new Error('所选项目不存在或不属于当前运动会，请重新选择');
    for (const id of unique) { await db.meetEvents.update(id,normalized); await recalcEventPoints(id); }
    return unique.length;
  });
}
