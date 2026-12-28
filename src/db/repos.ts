import { db } from './db';
import { readSchoolTimes, validateSchoolTimes, withSchoolTimes, type SchoolPeriod } from '../lib/schoolTimes';
import type {
  ClassRecord,
  Enrollment,
  Grade,
  Semester,
  Student,
} from './types';
import { guessSemesterName, schoolYearName, schoolYearRange, todayISO } from '../lib/format';

/* ---------------- 学年 / 学期 ---------------- */

export function listYears() {
  return db.years.toArray();
}

export async function getCurrentYear() {
  const years = await db.years.toArray();
  return years.find((y) => y.isCurrent) ?? years[years.length - 1];
}

export async function getCurrentSemester() {
  const year = await getCurrentYear();
  if (!year) return undefined;
  const list = await db.semesters.where('yearId').equals(year.id!).toArray();
  return list.find((s) => s.isCurrent) ?? list[0];
}

export async function createYear(name = schoolYearName(), startYear = Number(name.slice(0, 4))) {
  name = name.trim();
  if (!name) throw new Error('学年名称不能为空');
  if (await db.years.filter((year) => year.name.trim() === name).first()) throw new Error('已存在同名学年，请勿重复创建');
  const { startDate, endDate } = schoolYearRange(startYear);
  const id = await db.years.add({ name, startDate, endDate, isCurrent: false, createdAt: Date.now() });
  await db.semesters.bulkAdd([
    {
      yearId: id,
      name: '上学期',
      startDate: `${startYear}-09-01`,
      endDate: `${startYear + 1}-01-31`,
      isCurrent: false,
    },
    {
      yearId: id,
      name: '下学期',
      startDate: `${startYear + 1}-02-01`,
      endDate: `${startYear + 1}-07-15`,
      isCurrent: false,
    },
  ]);
  if ((await db.years.count()) === 1) await setCurrentYear(id);
  return id;
}

export async function setCurrentYear(id: number) {
  await db.transaction('rw', db.years, db.semesters, async () => {
    if (!(await db.years.get(id))) throw new Error('学年不存在');
    await db.semesters.toCollection().modify({ isCurrent: false });
    await db.years.toCollection().modify({ isCurrent: false });
    await db.years.update(id, { isCurrent: true });
    const list = await db.semesters.where('yearId').equals(id).toArray();
    const target = guessSemesterName();
    for (const s of list) {
      await db.semesters.update(s.id!, { isCurrent: s.name === target });
    }
  });
}

export async function deleteYear(id: number) {
  const count = await db.classes.where('yearId').equals(id).count();
  if (count > 0) throw new Error(`该学年下还有 ${count} 个班级，请先处理班级后再删除`);
  await db.transaction('rw', db.years, db.semesters, async () => {
    await db.semesters.where('yearId').equals(id).delete();
    await db.years.delete(id);
  });
}

export function listSemesters(yearId: number): Promise<Semester[]> {
  return db.semesters.where('yearId').equals(yearId).toArray();
}

/* ---------------- 班级 ---------------- */

export function listClasses(yearId?: number) {
  return yearId ? db.classes.where('yearId').equals(yearId).toArray() : db.classes.toArray();
}

export async function createClass(input: {
  yearId: number;
  grade: Grade;
  name: string;
  headTeacher?: string;
  expectedSize?: number;
}) {
  validateClass(input);
  const dup = await db.classes
    .where('yearId')
    .equals(input.yearId)
    .filter((c) => c.grade === input.grade && c.name === input.name.trim())
    .first();
  if (dup) throw new Error('同年级下已存在同名班级');
  return db.classes.add({ ...input, name: input.name.trim(), createdAt: Date.now() });
}

function validateClass(input: { name?: string; expectedSize?: number }) {
  if (input.name !== undefined && !input.name.trim()) throw new Error('班名不能为空');
  if (input.expectedSize !== undefined && (!Number.isSafeInteger(input.expectedSize) || input.expectedSize <= 0)) throw new Error('预计班额须为正整数');
}

export async function updateClass(id: number, patch: Partial<ClassRecord>) {
  validateClass(patch);
  await db.classes.update(id, { ...patch, ...(patch.name !== undefined ? { name: patch.name.trim() } : {}) });
}

export async function deleteClass(id: number) {
  const count = await db.enrollments.where('classId').equals(id).count();
  if (count > 0) throw new Error(`该班级还有 ${count} 名在册学生，请先移除学生`);
  await db.classes.delete(id);
}

/** 下一个可用班名：1班、2班…… */
export async function nextClassName(yearId: number, grade: Grade) {
  const list = await db.classes
    .where('yearId')
    .equals(yearId)
    .filter((c) => c.grade === grade)
    .toArray();
  const nums = list
    .map((c) => Number(c.name.replace(/[^\d]/g, '')))
    .filter((n) => Number.isFinite(n));
  return `${(nums.length ? Math.max(...nums) : 0) + 1}班`;
}

/** 复制上一学年的班级结构（不带学生） */
export async function copyClassStructure(fromYearId: number, toYearId: number) {
  const source = await db.classes.where('yearId').equals(fromYearId).toArray();
  let created = 0;
  for (const c of source) {
    const existed = await db.classes
      .where('yearId')
      .equals(toYearId)
      .filter((x) => x.grade === c.grade && x.name === c.name)
      .first();
    if (existed) continue;
    await db.classes.add({
      yearId: toYearId,
      grade: c.grade,
      name: c.name,
      headTeacher: c.headTeacher,
      expectedSize: c.expectedSize,
      createdAt: Date.now(),
    });
    created += 1;
  }
  return { created, total: source.length };
}

/** 升年级向导：九年级毕业，其余整体升一级并带入学生 */
export async function promoteYear(fromYearId: number, toYearId: number) {
  const source = await db.classes.where('yearId').equals(fromYearId).toArray();
  let created = 0;
  let graduates = 0;
  let enrolled = 0;

  for (const c of source) {
    if (c.grade === 9) {
      graduates += 1;
      continue;
    }
    const grade = (c.grade + 1) as Grade;
    let target = await db.classes
      .where('yearId')
      .equals(toYearId)
      .filter((x) => x.grade === grade && x.name === c.name)
      .first();
    if (!target) {
      const id = await db.classes.add({
        yearId: toYearId,
        grade,
        name: c.name,
        headTeacher: c.headTeacher,
        expectedSize: c.expectedSize,
        createdAt: Date.now(),
      });
      target = await db.classes.get(id);
      created += 1;
    }
    const members = await db.enrollments
      .where('classId')
      .equals(c.id!)
      .filter((e) => e.status === '在读')
      .toArray();
    for (const m of members) {
      const dup = await db.enrollments
        .where('classId')
        .equals(target!.id!)
        .filter((e) => e.studentId === m.studentId)
        .first();
      if (dup) continue;
      await db.enrollments.add({
        studentId: m.studentId,
        classId: target!.id!,
        classNo: m.classNo,
        status: '在读',
        joinedAt: todayISO(),
      });
      enrolled += 1;
    }
  }
  return { created, graduates, enrolled };
}

/* ---------------- 学生 / 就读记录 ---------------- */

export interface StudentRow {
  enrollment: Enrollment;
  student: Student;
}

export async function listStudentsOfClass(classId: number): Promise<StudentRow[]> {
  const enrollments = await db.enrollments.where('classId').equals(classId).toArray();
  const students = await db.students.bulkGet(enrollments.map((e) => e.studentId));
  const rows: StudentRow[] = [];
  enrollments.forEach((e, i) => {
    const s = students[i];
    if (s) rows.push({ enrollment: e, student: s });
  });
  return rows.sort((a, b) => a.enrollment.classNo - b.enrollment.classNo);
}

export async function nextClassNo(classId: number) {
  const list = await db.enrollments.where('classId').equals(classId).toArray();
  return (list.length ? Math.max(...list.map((e) => e.classNo)) : 0) + 1;
}

export async function addStudentToClass(
  classId: number,
  input: { name: string; gender: Student['gender']; schoolNo?: string; specialNote?: string },
) {
  const name = input.name.trim();
  if (!name) throw new Error('姓名不能为空');
  return db.transaction('rw', db.students, db.enrollments, async () => {
    const schoolNo = input.schoolNo?.trim();
    const existing = schoolNo
      ? await db.students.where('schoolNo').equals(schoolNo).first()
      : undefined;
    const roster = await listStudentsOfClass(classId);
    const duplicate = roster.find((row) => schoolNo ? row.student.schoolNo === schoolNo : row.student.name === name && row.student.gender === input.gender);
    if (duplicate) return { studentId: duplicate.student.id!, enrollmentId: duplicate.enrollment.id!, classNo: duplicate.enrollment.classNo, skipped: true };
    if (existing && (existing.name !== name || existing.gender !== input.gender)) throw new Error('该学号已属于其他姓名或性别的学生，请核对');
    const studentId = existing?.id ?? await db.students.add({
      name,
      gender: input.gender,
      schoolNo: input.schoolNo?.trim() || undefined,
      specialNote: input.specialNote?.trim() || undefined,
      createdAt: Date.now(),
    });
    const classNo = await nextClassNo(classId);
    const enrollmentId = await db.enrollments.add({
      studentId,
      classId,
      classNo,
      status: '在读',
      joinedAt: todayISO(),
    });
    return { studentId, enrollmentId, classNo, skipped: false };
  });
}

export async function updateStudent(id: number, patch: Partial<Student>) {
  await db.students.update(id, patch);
}

export async function updateEnrollment(id: number, patch: Partial<Enrollment>) {
  await db.enrollments.update(id, patch);
}

export async function removeFromClass(enrollmentId: number) {
  await db.transaction('rw', db.students, db.enrollments, async () => {
    const e = await db.enrollments.get(enrollmentId);
    if (!e) return;
    await db.enrollments.delete(enrollmentId);
    const left = await db.enrollments.where('studentId').equals(e.studentId).count();
    if (left === 0) await db.students.delete(e.studentId);
  });
}

export async function getStudentHistory(studentId: number) {
  const rows = await db.enrollments.where('studentId').equals(studentId).toArray();
  const classes = await db.classes.bulkGet(rows.map((r) => r.classId));
  const years = await db.years.toArray();
  return rows
    .map((enrollment, i) => {
      const cls = classes[i];
      const year = years.find((y) => y.id === cls?.yearId);
      return { enrollment, class: cls, year };
    })
    .sort((a, b) => (b.year?.name ?? '').localeCompare(a.year?.name ?? ''));
}

/* ---------------- 备份 / 恢复 ---------------- */

export interface BackupFile {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  tables: Record<string, unknown[]>;
  schoolTimes?: SchoolPeriod[];
}

export const APP_KEY = 'sports-teacher-workbench';

export async function exportAll(): Promise<BackupFile> {
  const tables: Record<string, unknown[]> = {};
  for (const t of db.tables) {
    tables[t.name] = await t.toArray();
  }
  return { app: APP_KEY, schemaVersion: 1, exportedAt: new Date().toISOString(), tables, schoolTimes: readSchoolTimes() };
}

export function validateBackup(data: unknown): BackupFile {
  const file = data as BackupFile;
  if (!file || file.app !== APP_KEY || !file.tables || typeof file.tables !== 'object' || Array.isArray(file.tables)) {
    throw new Error('不是本应用导出的备份文件');
  }
  const missing = db.tables.filter((table) => !Object.prototype.hasOwnProperty.call(file.tables, table.name)).map((table) => table.name);
  if (missing.length) throw new Error(`备份缺少 ${missing.length} 张数据表（${missing.join('、')}），已取消导入。`);
  if (db.tables.some((table) => !Array.isArray(file.tables[table.name]))) throw new Error('备份中的数据表格式不正确，已取消导入。');
  if (file.schemaVersion !== 1) throw new Error('备份版本不受支持，请升级工作台后重试');
  const required: Record<string,Record<string,string>> = {
    years:{name:'string'}, semesters:{yearId:'number',name:'string',startDate:'string',endDate:'string'},classes:{yearId:'number',name:'string',grade:'number'},
    students:{name:'string',gender:'string'},enrollments:{studentId:'number',classId:'number'},units:{classId:'number',semesterId:'number',name:'string',lessonCount:'number'},
    lessons:{classId:'number',semesterId:'number',date:'string',period:'number'},timetable:{classId:'number',semesterId:'number',weekday:'number',period:'number'},
    plans:{title:'string'},attendance:{lessonId:'number',studentId:'number'},observations:{lessonId:'number',studentId:'number'},fitnessTests:{studentId:'number',semesterId:'number',item:'string',value:'number'},
    fitnessStandards:{item:'string',gender:'string'},meets:{name:'string',startDate:'string',endDate:'string'},meetEvents:{meetId:'number',name:'string'},entries:{eventId:'number',studentId:'number',classId:'number'},results:{eventId:'number',studentId:'number'},
    teams:{name:'string'},athletes:{teamId:'number',studentId:'number'},trainingPlans:{teamId:'number',phase:'string',weekNo:'number'},trainingLogs:{teamId:'number',date:'string'},records:{eventName:'string',group:'string',mark:'string'}
  };
  const tables: Record<string,unknown[]> = {};
  for (const table of db.tables) {
    const unique = new Map<number,unknown>();
    file.tables[table.name].forEach((value,index) => {
      const fail = (field: string): never => {throw new Error(`备份表 ${table.name} 第 ${index+1} 行的 ${field} 无效，已取消导入`);};
      if (!value || typeof value !== 'object' || Array.isArray(value)) fail('记录');
      const row = value as Record<string,unknown>;
      if (!Number.isSafeInteger(row.id) || Number(row.id) <= 0) fail('id');
      for (const [key,type] of Object.entries(required[table.name] ?? {})) {
        if (typeof row[key] !== type || (type === 'string' && !(row[key] as string).trim()) || (type === 'number' && !Number.isFinite(row[key]))) fail(key);
      }
      if (table.name === 'students' && !['男','女'].includes(row.gender as string)) fail('gender');
      unique.set(row.id as number,value);
    });
    tables[table.name] = [...unique.values()];
  }
  if (Object.prototype.hasOwnProperty.call(file, 'schoolTimes')) validateSchoolTimes(file.schoolTimes);
  return {...file,tables};
}

export async function importAll(data: unknown) {
  const file = validateBackup(data);
  await withSchoolTimes(file.schoolTimes, () => db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await db.table(t.name).clear();
    }
    for (const t of db.tables) {
      const rows = file.tables[t.name];
      if (Array.isArray(rows) && rows.length > 0) {
        await db.table(t.name).bulkPut(rows);
      }
    }
  }));
}

export async function clearAll() {
  await withSchoolTimes([], () => db.transaction('rw', db.tables, async () => {
    for (const t of db.tables) {
      await db.table(t.name).clear();
    }
  }));
}

export async function isEmpty() {
  const [years, students, plans] = await Promise.all([
    db.years.count(),
    db.students.count(),
    db.plans.count(),
  ]);
  return years === 0 && students === 0 && plans === 0;
}

