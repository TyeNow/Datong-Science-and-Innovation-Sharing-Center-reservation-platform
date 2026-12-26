/**
 * 成长档案 Excel 工作簿构建（V2.9.5）
 *
 * exportGrowth 已把学生全量档案聚合成一个 JSON 对象；本模块把它摊成多张工作表，
 * 让家长/评审用 Excel 直接查看。抽成纯函数便于单测，不依赖 Prisma / ExcelJS 实例。
 * 所有单元格经 sanitizeCell 中和公式注入（= + - @ 开头加单引号）。
 */
import { sanitizeCell } from "../../common/utils/csv";

export type GrowthSheet = { name: string; rows: string[][] };

/** 单元格值统一字符串化：对象/数组 JSON 序列化，空值转空串，再防公式注入。 */
export function stringifyCellValue(value: unknown): string {
  let text: string;
  if (value === null || value === undefined) text = "";
  else if (typeof value === "object") {
    try {
      text = JSON.stringify(value);
    } catch {
      text = String(value);
    }
  } else text = String(value);
  return sanitizeCell(text);
}

type SectionDef<T> = {
  name: string;
  key: keyof GrowthExportData;
  columns: Array<[label: string, pick: (row: T) => unknown]>;
};

export type GrowthExportData = {
  student?: Record<string, unknown>;
  school_year?: unknown;
  exported_at?: unknown;
  projects?: Array<Record<string, unknown>>;
  records?: Array<Record<string, unknown>>;
  scales?: Array<Record<string, unknown>>;
  sessions?: Array<Record<string, unknown>>;
  contributions?: Array<Record<string, unknown>>;
  assessments?: Array<Record<string, unknown>>;
  snapshots?: Array<Record<string, unknown>>;
};

const text = (r: Record<string, unknown>, k: string) => r[k];
const num = (r: Record<string, unknown>, k: string) => r[k];

const SECTIONS: Array<SectionDef<Record<string, unknown>>> = [
  {
    name: "课题档案", key: "projects",
    columns: [
      ["标题", (r) => text(r, "title")], ["摘要", (r) => text(r, "summary")],
      ["状态", (r) => text(r, "status")], ["进度", (r) => num(r, "progress")],
      ["来源", (r) => text(r, "source")], ["创建时间", (r) => text(r, "created_at")],
    ],
  },
  {
    name: "实验记录", key: "records",
    columns: [
      ["版本", (r) => num(r, "version_no")], ["课题", (r) => text(r, "project_title")],
      ["问题", (r) => text(r, "question")], ["假设", (r) => text(r, "hypothesis")],
      ["方案", (r) => text(r, "plan")], ["失败记录", (r) => text(r, "failure_note")],
      ["迭代", (r) => text(r, "iteration_note")], ["反思", (r) => text(r, "reflection")],
      ["发生时间", (r) => text(r, "happened_at")],
    ],
  },
  {
    name: "量表结果", key: "scales",
    columns: [
      ["量表", (r) => text(r, "instrument")], ["轮次", (r) => num(r, "round")],
      ["原始总分", (r) => num(r, "raw_total")], ["维度得分", (r) => text(r, "dimension_scores")],
      ["施测时间", (r) => text(r, "administered_at")], ["备注", (r) => text(r, "note")],
    ],
  },
  {
    name: "实验会话", key: "sessions",
    columns: [
      ["日期", (r) => text(r, "session_date")], ["状态", (r) => text(r, "status")],
      ["结论", (r) => text(r, "conclusion")], ["完成时间", (r) => text(r, "completed_at")],
    ],
  },
  {
    name: "班级共建", key: "contributions",
    columns: [
      ["类型", (r) => text(r, "post_type")], ["标题", (r) => text(r, "title")],
      ["正文", (r) => text(r, "body")], ["审核状态", (r) => text(r, "review_status")],
      ["创建时间", (r) => text(r, "created_at")],
    ],
  },
  {
    name: "成长评价", key: "assessments",
    columns: [
      ["评价者角色", (r) => text(r, "assessor_role")], ["评价者", (r) => text(r, "assessor_name")],
      ["轮次", (r) => num(r, "round")], ["维度得分", (r) => text(r, "dimension_scores")],
      ["评语", (r) => text(r, "comment")], ["创建时间", (r) => text(r, "created_at")],
    ],
  },
  {
    name: "成长快照", key: "snapshots",
    columns: [
      ["学年", (r) => text(r, "school_year")], ["学期", (r) => text(r, "term")],
      ["维度", (r) => text(r, "dimensions")], ["课题数", (r) => num(r, "projects")],
      ["记录数", (r) => num(r, "records")], ["快照时间", (r) => text(r, "snapshot_at")],
    ],
  },
];

/** 把 exportGrowth 的返回对象转成「工作表 → 二维字符串表」。 */
export function growthWorkbookSheets(data: GrowthExportData): GrowthSheet[] {
  const student = data.student ?? {};
  const info: GrowthSheet = {
    name: "学生信息",
    rows: [
      ["字段", "值"],
      ...([
        ["姓名", student.name],
        ["学号/工号", student.principal],
        ["班级", student.class_name],
        ["年级", student.grade],
        ["学年", data.school_year],
        ["导出时间", data.exported_at],
      ] as Array<[string, unknown]>).map(([label, value]) => [label, stringifyCellValue(value)]),
    ],
  };
  const sections = SECTIONS.map((def): GrowthSheet => {
    const rows = (data[def.key] ?? []) as Array<Record<string, unknown>>;
    return {
      name: def.name,
      rows: [
        def.columns.map(([label]) => label),
        ...rows.map((row) => def.columns.map(([, pick]) => stringifyCellValue(pick(row)))),
      ],
    };
  });
  return [info, ...sections];
}
