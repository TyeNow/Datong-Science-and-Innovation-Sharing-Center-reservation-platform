/** V2.0 科创成长证据平台：与后端 /v2/* 接口一一对应的响应形状。 */

export interface V2Meta {
  school_year: string;
  role: 'admin' | 'teacher' | 'student';
  rubric: { id: string; version_label: string; framework_note: string | null; status: string } | null;
  cobuild_types: { key: string; label: string; note: string }[];
  levels: Record<string, string>;
  project_count: number;
  record_count: number;
}

export interface V2Project {
  id: string;
  title: string;
  summary: string | null;
  class_name: string | null;
  school_year: string;
  source: string;
  parent_project_id: string | null;
  status: string;
  owner_id: string;
  owner_name: string;
  advisor_name: string | null;
  record_count: number;
  created_at: string;
}

export interface V2Record {
  id: string;
  project_id: string;
  version_no: number;
  question: string | null;
  hypothesis: string | null;
  plan: string | null;
  failure_note: string | null;
  iteration_note: string | null;
  reflection: string | null;
  happened_at: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export interface V2Attachment {
  id: string;
  record_id: string | null;
  project_id: string | null;
  file_name: string;
  mime_type: string | null;
  size_bytes: number;
  version_no: number;
  uploaded_by: string;
  created_at: string;
  url: string;
}

export interface V2Assessment {
  id: string;
  assessor_role: string;
  assessor_name: string;
  round: string;
  dimension_scores: Record<string, string>;
  comment: string | null;
  created_at: string;
}

export interface V2RecordDetail extends V2Record {
  attachments: V2Attachment[];
  assessments: V2Assessment[];
}

export interface V2ProjectDetail extends V2Project {
  members: { user_id: string; role: string }[];
  records: V2Record[];
  attachments: V2Attachment[];
}

export interface V2RubricDimension {
  key: string;
  label: string;
  source: string;
  what: string;
  levels: Record<string, string>;
}

export interface V2Rubric {
  id: string;
  version_label: string;
  framework_note: string | null;
  status: string;
  dimensions: V2RubricDimension[];
  published_at: string | null;
}

export interface V2Scale {
  id: string;
  student_id: string;
  student_name: string;
  school_year: string;
  round: string;
  instrument: string;
  dimension_scores: Record<string, number>;
  raw_total: number | null;
  administered_at: string | null;
  note: string | null;
}

export interface V2Stat {
  id: string;
  school_year: string;
  term: string;
  class_name: string | null;
  experiment_count: number;
  student_participation_count: number;
  exhibition_count: number;
  scale_score_summary: unknown;
  created_at: string;
}

export interface V2Cobuild {
  id: string;
  post_type: string;
  post_type_label: string;
  title: string;
  body: string | null;
  attachments: unknown;
  display_name: string;
  class_name: string;
  review_status: string;
  project_id: string | null;
  real_name: string | null;
  created_at: string;
}

export interface V2ReportDimension {
  key: string;
  label: string;
  source: string;
  levels: Record<string, string>;
  self: string | null;
  peer: string | null;
  teacher: string | null;
  teacher_label: string | null;
  evidence: string | null;
}

export interface V2ReportFailureStep {
  id: string;
  project_id: string;
  project_title: string;
  attempt_no: number;
  category: string;
  symptom: string;
  cause: string | null;
  change: string | null;
  status: 'open' | 'resolved';
  occurred_on: string | null;
}

export interface V2Report {
  student: { id: string; name: string; class_name: string | null; grade: string | null };
  school_year: string;
  rubric_version: string;
  levels: Record<string, string>;
  dimensions: V2ReportDimension[];
  record_count: number;
  project_count: number;
  /** V2.4 · 失败与试错档案：报告里呈现迭代过程 */
  failure_count: number;
  resolved_failure_count: number;
  attempts_by_project: Array<{ project_id: string; title: string; attempts: number }>;
  failure_timeline: V2ReportFailureStep[];
  has_baseline: boolean;
  has_post: boolean;
  scale: {
    pre: { instrument: string; dimension_scores: Record<string, number> } | null;
    post: { instrument: string; dimension_scores: Record<string, number> } | null;
  };
  narrative: string;
  generated_at: string;
  shared?: boolean;
  /**
   * V2.6.5 · 自定义报告章节（教师评语、学生自评、家长寄语、下阶段计划）。
   *
   * is_html 区分富文本与纯文本：历史章节是纯文本，不能当 HTML 渲染。
   */
  sections?: Array<{
    section_key: string;
    title: string;
    body: string | null;
    is_html?: boolean;
    author_name?: string | null;
  }>;
}

export interface V2Share {
  token: string;
  url: string;
  expires_at: string;
}

export interface V2RecordBody {
  question?: string;
  hypothesis?: string;
  plan?: string;
  failure_note?: string;
  iteration_note?: string;
  reflection?: string;
  happened_at?: string;
  lab_id?: string;
}

/** 六段式档案正文，V2Record 上同样存在，供表单与列表复用以保证类型安全。 */
export type RecordFieldKey =
  | 'question'
  | 'hypothesis'
  | 'plan'
  | 'failure_note'
  | 'iteration_note'
  | 'reflection';
