import Dexie, { type Table } from 'dexie';
import type {
  AcademicYear,
  Athlete,
  Attendance,
  ClassRecord,
  Enrollment,
  Entry,
  FitnessStandard,
  FitnessTest,
  Lesson,
  LessonPlan,
  Meet,
  MeetEvent,
  Observation,
  ResultRecord,
  SchoolRecord,
  Student,
  Semester,
  Team,
  TimetableSlot,
  TrainingLog,
  TrainingPlan,
  Unit,
} from './types';

/**
 * 本地优先数据库。
 * 表结构一次建全（20 张），后续阶段只加字段、不改索引，避免数据迁移。
 */
export class AppDB extends Dexie {
  years!: Table<AcademicYear, number>;
  semesters!: Table<Semester, number>;
  classes!: Table<ClassRecord, number>;
  students!: Table<Student, number>;
  enrollments!: Table<Enrollment, number>;
  units!: Table<Unit, number>;
  lessons!: Table<Lesson, number>;
  plans!: Table<LessonPlan, number>;
  attendance!: Table<Attendance, number>;
  observations!: Table<Observation, number>;
  fitnessStandards!: Table<FitnessStandard, number>;
  fitnessTests!: Table<FitnessTest, number>;
  meets!: Table<Meet, number>;
  meetEvents!: Table<MeetEvent, number>;
  entries!: Table<Entry, number>;
  results!: Table<ResultRecord, number>;
  teams!: Table<Team, number>;
  athletes!: Table<Athlete, number>;
  trainingPlans!: Table<TrainingPlan, number>;
  trainingLogs!: Table<TrainingLog, number>;
  records!: Table<SchoolRecord, number>;
  timetable!: Table<TimetableSlot, number>;

  constructor() {
    super('sports-teacher-workbench');
    this.version(1).stores({
      years: '++id, name',
      semesters: '++id, yearId, name',
      classes: '++id, yearId, grade',
      students: '++id, name, schoolNo',
      enrollments: '++id, studentId, classId, status',
      units: '++id, classId, semesterId',
      lessons: '++id, classId, semesterId, unitId',
      plans: '++id, title, *tags, updatedAt',
      attendance: '++id, lessonId, studentId',
      observations: '++id, lessonId, studentId',
      fitnessStandards: '++id, stage, gender, item',
      fitnessTests: '++id, batchId, studentId, semesterId',
      meets: '++id, yearId',
      meetEvents: '++id, meetId',
      entries: '++id, eventId, studentId',
      results: '++id, eventId, studentId',
      teams: '++id, sport',
      athletes: '++id, teamId, studentId',
      trainingPlans: '++id, teamId, weekNo',
      trainingLogs: '++id, teamId',
    });
    this.version(2).stores({
      records: '++id, eventName, group',
    });
    this.version(3).stores({
      timetable: '++id, classId, semesterId',
    });
  }
}

export const db = new AppDB();

