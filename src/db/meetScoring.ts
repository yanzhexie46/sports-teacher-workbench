import type { MeetEvent } from './types';
export const NINE_POINTS = [9,7,6,5,4,3,2,1];
export const SEVEN_POINTS = [7,5,4,3,2,1];
export type ScoringSettings = Pick<MeetEvent,'pointsTable'|'placesAwarded'|'teamMultiplier'>;
export function validateScoring(settings: ScoringSettings) {
  const table = settings.pointsTable ?? NINE_POINTS;
  if (!Array.isArray(table) || !table.length || table.some((value,index) => !Number.isFinite(value) || value < 0 || !Number.isFinite(value * 6) || (index > 0 && value > table[index - 1]))) throw new Error('名次得分须为有限非负数，后一名得分不能高于前一名');
  const places = settings.placesAwarded ?? table.length;
  if (!Number.isSafeInteger(places) || places < 0 || places > table.length) throw new Error('计分名额须为 0 到得分表名次数量之间的整数');
  if (![1,2,3].includes(settings.teamMultiplier ?? 1)) throw new Error('项目倍数须为 1、2 或 3');
}
export function scoringOf(event: ScoringSettings) {
  const table = event.pointsTable ?? NINE_POINTS;
  return {table,places:event.placesAwarded ?? table.length,projectMultiplier:event.teamMultiplier ?? 1};
}
/** Record and level bonuses combine into one x2; project x1/x2/x3 multiplies that bonus. */
export function scoreFor(event: ScoringSettings,rank?: number,recordMultiplier = 1) {
  if (rank !== undefined && (!Number.isSafeInteger(rank) || rank < 1)) throw new Error('名次须为正整数，未录入请留空');
  const {table,places,projectMultiplier} = scoringOf(event);
  const basePoints = rank === undefined ? undefined : rank <= places ? table[rank - 1] ?? 0 : 0;
  const points = basePoints === undefined ? undefined : Number((basePoints * projectMultiplier * recordMultiplier).toFixed(10));
  return {basePoints,points,projectMultiplier};
}
export function scoringSummary(event: ScoringSettings) {
  const {table,places,projectMultiplier} = scoringOf(event);
  return `${table.join('/')} 分 · 前 ${places} 名计分 · 项目 ×${projectMultiplier}`;
}
