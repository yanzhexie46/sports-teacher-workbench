import { db } from './db';
import { createYear } from './repos';
import type { Grade, Student } from './types';
import { GRADES, schoolYearName } from '../lib/format';

const SURNAMES = '王李张刘陈杨赵黄周吴徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾肖田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤'.split(
  '',
);

const GIVEN = '一诺 子涵 浩然 欣怡 雨桐 梓涵 宇航 思远 佳怡 俊杰 明轩 诗涵 天佑 若曦 子轩 嘉怡 博文 雅静 晨阳 梦琪 泽宇 语嫣 皓轩 紫涵 瑞霖 依诺 星辰 书瑶 铭泽 静怡 睿哲 可欣 文博 心怡 一鸣 诗琪 弘毅 雨萱 承宇 悦然 思彤 昊磊 梦洁 子墨 佳琪 天宇 语昕 昱辰 思妍 一凡 若雪 梓萱 宇轩 雨琪 俊熙 欣然 泽楷 雨萌 子琪 亦凡 雅琪 明哲 佳颖 俊宇 诗蕊 文轩 丽娜 志远 晓彤 建华 婷婷 宏伟 佳慧 鹏飞 雪梅 建国 秀英'.split(
  ' ',
);

/** 确定性生成不重复的中文姓名，示例数据每次一致 */
function buildNames(total: number): string[] {
  const used = new Set<string>();
  const out: string[] = [];
  let k = 0;
  while (out.length < total && k < 200000) {
    const surname = SURNAMES[k % SURNAMES.length];
    const given = GIVEN[Math.floor(k / SURNAMES.length) % GIVEN.length];
    const name = surname + given;
    if (!used.has(name)) {
      used.add(name);
      out.push(name);
    }
    k += 1;
  }
  return out;
}

/** Per-class sizes; all writes remain in one empty-database transaction. */
export async function generateDemoData(classSizes: number[] = [42, 45, 38, 46]) {
  if (!Array.isArray(classSizes) || classSizes.length < 1 || classSizes.length > 12) throw new Error('班级数须为 1–12 的整数');
  if (classSizes.some((size) => !Number.isSafeInteger(size) || size < 10 || size > 80)) throw new Error('各班人数须为 10–80 的整数');
  const classCount = classSizes.length;
  return db.transaction('rw', db.tables, async () => {
  if ((await Promise.all(db.tables.map((table) => table.count()))).some((count) => count > 0)) {
    throw new Error('已有数据，不能混入示例数据；请使用空的浏览器环境体验');
  }

  const startYear = new Date().getFullYear();
  const yearName = schoolYearName(startYear);
  const yearId = await createYear(yearName, startYear);
  const semesters = await db.semesters.where('yearId').equals(yearId).toArray();
  const currentSemester = semesters.find((semester) => semester.isCurrent) ?? semesters[0];

  const total = classSizes.reduce((sum,size) => sum + size, 0);
  let offset = 0;
  const names = buildNames(total);
  const perGradeCount: Record<number, number> = { 7: 0, 8: 0, 9: 0 };
  let seq = 0;
  let studentCount = 0;

  for (let i = 0; i < classCount; i += 1) {
    const size = classSizes[i];
    const grade = GRADES[i % GRADES.length] as Grade;
    perGradeCount[grade] += 1;
    const classId = await db.classes.add({
      yearId,
      grade,
      name: `${perGradeCount[grade]}班`,
      expectedSize: size,
      createdAt: Date.now(),
    });
    const demoVenues = ['田径场', '篮球场', '操场东侧', '体育馆', '排球场'];
    const demoSlot = { weekday: (i % 5) + 1, period: Math.floor(i / 5) + 1, venue: demoVenues[i % demoVenues.length] };
    if (currentSemester?.id) {
      await db.timetable.add({ classId, semesterId: currentSemester.id, ...demoSlot });
    }

    const cohortYear = startYear - (grade - 7);
    const students: Student[] = [];
    const rows: Array<{ student: Student; classNo: number }> = [];
    for (let j = 0; j < size; j += 1) {
      const name = names[offset + j];
      const gender: Student['gender'] = (offset + j) % 2 === 0 ? '男' : '女';
      const student: Student = {
        name,
        gender,
        schoolNo: `${cohortYear}${String(seq + 1).padStart(4, '0')}`,
        createdAt: Date.now(),
      };
      seq += 1;
      students.push(student);
      rows.push({ student, classNo: j + 1 });
    }

    const ids = await db.students.bulkAdd(students, { allKeys: true });
    await db.enrollments.bulkAdd(
      ids.map((studentId, index) => ({
        studentId,
        classId,
        classNo: rows[index].classNo,
        status: '在读' as const,
        joinedAt: `${startYear}-09-01`,
      })),
    );
    studentCount += size;
    offset += size;
  }

  return { yearId, classCount, studentCount };
  });
}

