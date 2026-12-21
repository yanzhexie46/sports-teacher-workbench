import { db } from './db';
import { updateEvent } from './meets';
import { validateEventSchedule,validateUnits } from './meetSchedule';
import type { MeetUnit } from './types';

export async function saveMeetUnits(meetId: number,units: MeetUnit[]) {
  return db.transaction('rw',db.meets,db.meetEvents,async () => {
    const meet = await db.meets.get(meetId);
    if (!meet) throw new Error('运动会不存在');
    validateUnits(units,meet);
    const events = await db.meetEvents.where('meetId').equals(meetId).toArray();
    const previous = new Set((meet.units ?? []).map((unit) => unit.id));
    for (const event of events) if (event.unitId) {
      if (previous.has(event.unitId) && !units.some((unit) => unit.id === event.unitId)) throw new Error('该单元仍有项目，请先改派项目再删除');
      if (units.some((unit) => unit.id === event.unitId)) validateEventSchedule(event,{...meet,units});
    }
    await db.meets.update(meetId,{units:units.map((unit) => ({...unit,name:unit.name.trim(),venue:unit.venue?.trim() || undefined}))});
  });
}
export async function assignUnit(eventId: number,unitId?: string) { await updateEvent(eventId,{unitId:unitId || undefined}); }
