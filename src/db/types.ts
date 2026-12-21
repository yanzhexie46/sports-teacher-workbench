export type Grade = 7 | 8 | 9;
export type Gender = '男' | '女';
export type EnrollStatus = '在读' | '转入' | '转出' | '休学';

export interface AcademicYear {
  id?: number;
  name: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  createdAt: number;
}

export interface Semester {
  id?: number;
  yearId: number;
  name: '上学期' | '下学期';
  startDate: string;
  endDate: string;
  isCurrent: boolean;
}

export interface ClassRecord {
  id?: number;
  yearId: number;
  grade: Grade;
  name: string;
  headTeacher?: string;
  expectedSize?: number;
  note?: string;
  createdAt: number;
}

export interface Student {
  id?: number;
  name: string;
  gender: Gender;
  birthDate?: string;
  schoolNo?: string;
  specialNote?: string;
  createdAt: number;
}

export interface Enrollment {
  id?: number;
  studentId: number;
  classId: number;
  classNo: number;
  status: EnrollStatus;
  joinedAt: string;
  leftAt?: string;
}

/** 单元：绑定「班级 × 学期」，各班进度互不影响 */
export interface Unit {
  id?: number;
  classId: number;
  semesterId: number;
  sport: string;
  name: string;
  order: number;
  lessonCount: number;
}

/** 课次：某班某天第几节上了哪个教案 */
export interface Lesson {
  id?: number;
  unitId?: number;
  classId: number;
  semesterId: number;
  seq: number;
  date: string;
  period: number;
  planId?: number;
  status: '未上' | '已上' | '停课' | '调课' | '取消';
  /** regular = 按固定课表铺出来的；extra = 调休/活动后手动补的一节 */
  kind?: 'regular' | 'extra';
  achievement?: number;
  note?: string;
}

/** 固定课表：学校统一课表里，这个班每周几第几节上体育 */
export interface TimetableSlot {
  id?: number;
  classId: number;
  semesterId: number;
  /** 1=周一 … 7=周日 */
  weekday: number;
  period: number;
  venue?: string;
  note?: string;
}

/** 教案里「教学内容与时间分配」的分段行 */
export interface LessonSegment {
  phase: string;
  minutes?: number;
  content: string;
}

/** 教案：可复用的模板，与课次分离 */
export interface LessonPlan {
  id?: number;
  title: string;
  /** 学段（初中为主，预留小学/高中） */
  stage?: '小学' | '初中' | '高中';
  grade?: Grade;
  /** 适用班级，如「七年级1班」；模板可留空 */
  className?: string;
  /** 班级人数（用于估算练习密度） */
  studentCount?: number;
  sport?: string;
  /** 课时数，如 1、2 */
  duration?: number;
  /** 第几课时，如「第 2 课时」 */
  lessonIndex?: string;
  venue?: string;
  equipment?: string;
  objectiveAbility?: string;
  objectiveHealth?: string;
  objectiveCharacter?: string;
  keyPoint?: string;
  difficultPoint?: string;
  /** 教学内容与时间分配（结构化分段） */
  contentTable?: LessonSegment[];
  /** 旧版纯文本教学过程，保留兼容 */
  contentBlocks?: string;
  teachingMethod?: string;
  learningMethod?: string;
  formation?: string;
  /** 组织队形简图（dataURL） */
  formationImage?: string;
  density?: string;
  heartRate?: string;
  safety?: string;
  reflection?: string;
  tags?: string[];
  /** 关联的教学单元（用于「按单元筛选」） */
  unitId?: number;
  /** 标记为模板，新建时可从这里套用 */
  isTemplate?: boolean;
  source?: '本地' | '外部参考';
  sourceUrl?: string;
  /** 外部参考的抓取时间（毫秒时间戳） */
  fetchedAt?: number;
  createdAt?: number;
  updatedAt: number;
}

export interface Attendance {
  id?: number;
  lessonId: number;
  studentId: number;
  status: '出席' | '请假' | '缺席' | '免修';
  note?: string;
}

export interface Observation {
  id?: number;
  lessonId: number;
  studentId: number;
  participation?: number;
  cooperation?: number;
  skill?: number;
  discipline?: number;
  tags?: string[];
  comment?: string;
  createdAt: number;
}

export interface FitnessStandard {
  id?: number;
  stage: string;
  gender: Gender;
  item: string;
  scoreTable: string;
  version: string;
}

export interface FitnessTest {
  id?: number;
  batchId: string;
  studentId: number;
  semesterId: number;
  item: string;
  value: number;
  unit: string;
  score?: number;
  level?: string;
  testedAt: string;
}

export interface MeetEntryRules {
  athletesPerClass?: number;
  malePerClass?: number;
  femalePerClass?: number;
  individualPerPerson?: number;
  relayPerPerson?: number;
  teamPerPerson?: number;
  entriesPerClass?: number;
}

export interface MeetUnit { id: string; name: string; date: string; startTime: string; endTime: string; venue?: string }

export interface Meet {
  id?: number;
  name: string;
  yearId?: number;
  startDate: string;
  endDate: string;
  venue?: string;
  groups?: string;
  entryRules?: MeetEntryRules;
  units?: MeetUnit[];
}

export interface MeetEvent {
  id?: number;
  meetId: number;
  name: string;
  category: '径赛' | '田赛' | '趣味';
  /** 田径项目的成绩采集方式；老数据未填写时按 category 推断 */
  eventType?: 'track' | 'relay' | 'team' | 'field-distance' | 'field-height';
  /** 径赛轮次；首轮支持预赛与决赛 */
  rounds?: 'single' | 'prelim-final';
  /** 远度田赛每名运动员的试投/试跳次数 */
  attempts?: number;
  pointsTable?: number[];
  placesAwarded?: number;
  teamMultiplier?: 1 | 2 | 3;
  unitId?: string;
  minutesPerHeat?: number;
  /** Includes all attempts for one athlete, not the duration of a single attempt. */
  minutesPerAthlete?: number;
  group: string;
  /** 参赛年级：项目按年级分开比赛（七年级只跟七年级比） */
  grade?: number;
  /** 可选的项目比赛时段；只加普通字段，无需 IndexedDB 索引迁移 */
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  limitPerClass?: number;
  limitPerPerson?: number;
  /** 成绩越小越好（径赛类），默认按类别推断 */
  direction?: 'lower' | 'higher';
  /** 校记录成绩，例如 "7.20" 或 "5.60" */
  record?: string;
  recordHolder?: string;
  recordYear?: string;
  /** 国家二级运动员达标成绩，达到即双倍积分 */
  level2?: string;
}

export interface Entry {
  id?: number;
  eventId: number;
  studentId: number;
  /** 接力队成员名单；studentId 为队长，用于兼容既有成绩与档案关联 */
  relayMembers?: number[];
  /** General collective members; legacy relayMembers remains readable. */
  members?: number[];
  classId: number;
  seed?: number;
  /** 径赛分组 / 道次，可在秩序册里编排 */
  heat?: number;
  lane?: number;
  qualifyingHeat?: number;
  qualifyingLane?: number;
}

export interface ResultRecord {
  id?: number;
  eventId: number;
  studentId: number;
  heat?: number;
  lane?: number;
  result?: string;
  /** 远度田赛每次试跳/试投原始成绩，result 保存最佳成绩 */
  attempts?: string[];
  rank?: number;
  qualifyingResult?: string;
  qualifyingRank?: number;
  qualified?: boolean;
  /** 名次基础分 */
  basePoints?: number;
  /** 破校记录 / 达二级（两项同时完成不叠加，仍只 ×2） */
  recordBonus?: boolean;
  levelBonus?: boolean;
  /** 1 或 2 */
  multiplier?: number;
  points?: number;
}

/** 校记录档案：跨届保存，与某一届运动会的项目设置解耦 */
export interface SchoolRecord {
  id?: number;
  /** 项目名，例如「50 米」 */
  eventName: string;
  /** 组别，例如「初中男子」 */
  group: string;
  /** 记录成绩原文，例如「7.20」 */
  mark: string;
  holder: string;
  year: string;
  direction: 'lower' | 'higher';
  updatedAt: number;
}

export interface Team {  id?: number;
  name: string;
  sport: string;
  coach?: string;
}

export interface Athlete {
  id?: number;
  studentId: number;
  teamId: number;
  event?: string;
  joinedAt?: string;
  pb?: string;
}

export interface TrainingPlan {
  id?: number;
  teamId: number;
  phase: '准备期' | '竞赛期' | '恢复期';
  weekNo: number;
  content: string;
  volume?: string;
  intensity?: string;
}

export interface TrainingLog {
  id?: number;
  teamId: number;
  date: string;
  athleteId?: number;
  attendance?: '出勤' | '请假' | '缺席';
  completion?: number;
  rpe?: number;
  duration?: number;
  note?: string;
}

