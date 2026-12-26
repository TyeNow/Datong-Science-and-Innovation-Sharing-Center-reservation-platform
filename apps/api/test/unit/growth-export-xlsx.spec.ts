/**
 * 成长档案 Excel 导出 · 纯函数测试
 *
 * 背景：exportGrowth 已能聚合学生全量档案并返回 JSON，但前端只能下载 JSON，
 * 家长/评审看不懂。V2.9.5 增加 xlsx 导出，把同一份数据摊成多个工作表。
 * 这里验证：段落齐全、表头中文、对象值 JSON 化、公式注入被清洗、空数据不炸。
 */
import {
  growthWorkbookSheets,
  stringifyCellValue,
} from "../../src/modules/exports/growth-export-xlsx";

const sample = {
  student: { id: "s1", name: "张三", principal: "20260101", class_name: "高一二班", grade: "高一" },
  school_year: "2025-2026",
  exported_at: "2026-12-15T00:00:00.000Z",
  projects: [{ id: "p1", title: "桥梁承重", status: "active", progress: 60 }],
  records: [{ id: "r1", version_no: 2, question: "如何减重", reflection: "多试几次" }],
  scales: [{ instrument: "创造力", round: 1, raw_total: 88, dimension_scores: { a: 3, b: 4 } }],
  sessions: [{ session_date: "2026-11-01", status: "completed", conclusion: "完成搭建" }],
  contributions: [{ post_type: "note", title: "心得", body: "收获很大" }],
  assessments: [{ assessor_role: "teacher", round: 1, dimension_scores: { x: 5 }, comment: "优秀" }],
  snapshots: [{ school_year: "2025-2026", term: "上", dimensions: { creative: 4 } }],
};

describe("成长档案 Excel 工作簿", () => {
  it("生成八张工作表，覆盖学生信息与七个档案段", () => {
    const sheets = growthWorkbookSheets(sample);
    expect(sheets.map((s) => s.name)).toEqual([
      "学生信息", "课题档案", "实验记录", "量表结果",
      "实验会话", "班级共建", "成长评价", "成长快照",
    ]);
    expect(sheets.every((s) => s.rows.length >= 1)).toBe(true); // 至少一行表头
  });

  it("每段首行是中文表头，数据行数与源数据一致", () => {
    const sheets = growthWorkbookSheets(sample);
    const projects = sheets.find((s) => s.name === "课题档案")!;
    expect(projects.rows[0]).toContain("标题");
    expect(projects.rows[0]).toContain("状态");
    expect(projects.rows.length).toBe(2); // 表头 + 1 条
  });

  it("对象/数组值 JSON 字符串化，标量原样", () => {
    expect(stringifyCellValue({ a: 1 })).toBe('{"a":1}');
    expect(stringifyCellValue([1, 2])).toBe("[1,2]");
    expect(stringifyCellValue(null)).toBe("");
    expect(stringifyCellValue(undefined)).toBe("");
    expect(stringifyCellValue("=HYPERLINK")).toBe("'=HYPERLINK"); // 公式注入被中和
  });

  it("空档案也能生成表头，不抛错", () => {
    const sheets = growthWorkbookSheets({ ...sample, projects: [], records: [], contributions: [] });
    expect(sheets.find((s) => s.name === "课题档案")!.rows.length).toBe(1);
  });
});
