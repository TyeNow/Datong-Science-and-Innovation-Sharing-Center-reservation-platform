/**
 * V2.4 · 家长端反馈回传 契约测试
 *
 * 锁住六件事：
 *  1. 三个能力都有路由：有效期/停用开关、可见性配置、回执；
 *  2. 家长端接口免登录（凭 token），其余需要登录；
 *  3. 可见性维度是受控枚举七项，默认全部可见；
 *  4. 停用不等于删除：链接还在，可以恢复；
 *  5. 回执只有四类（看过/想说两句/有疑问/建议），不生成任何分数；
 *  6. 到期与停用的链接都不能再提交回执。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');

const service = read('src', 'modules', 'v2', 'parent-feedback.service.ts');
const controller = read('src', 'modules', 'v2', 'parent-feedback.controller.ts');
const migration = read('prisma', 'migrations', '0037_parent_feedback', 'migration.sql');
const schema = read('prisma', 'schema.prisma');
const digestPage = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'SharedDigestPage.tsx');
const familyPanel = read('..', '..', 'apps', 'web', 'src', 'pages', 'v2', 'hub', 'FamilyPanel.tsx');

describe('家长端反馈回传 · 路由与数据表', () => {
  it('三组能力都挂上了路由', () => {
    expect(controller).toContain('@Controller("v2-ext/parent-feedback")');
    // 有效期与停用
    expect(controller).toContain('@Get("subscriptions")');
    expect(controller).toContain('@Patch("subscriptions/:id")');
    // 可见性
    expect(controller).toContain('@Get("visibility")');
    expect(controller).toContain('@Post("visibility")');
    // 回执
    expect(controller).toContain('@Get("feedback")');
    expect(controller).toContain('@Post("feedback/:id/read")');
    expect(controller).toContain('@Delete("feedback/:id")');
    // 家长端
    expect(controller).toContain('@Get("public/:token")');
    expect(controller).toContain('@Post("public/:token/feedback")');
  });

  it('数据表与约束齐备', () => {
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_digest_visibility/);
    expect(migration).toMatch(/CREATE TABLE IF NOT EXISTS v2_parent_feedback/);
    expect(migration).toMatch(/v2_parent_feedback_kind_check/);
    expect(migration).toMatch(/UNIQUE \(student_id, scope\)/);
    // 订阅表补了有效期与停用原因
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS expires_at/);
    expect(migration).toMatch(/ADD COLUMN IF NOT EXISTS disabled_reason/);
    expect(schema).toMatch(/model V2DigestVisibility/);
    expect(schema).toMatch(/model V2ParentFeedback/);
  });
});

describe('家长端反馈回传 · 可见性', () => {
  it('内容维度是受控的七项', () => {
    expect(service).toMatch(/DIGEST_SCOPES/);
    for (const key of [
      'projects',
      'records',
      'contributions',
      'failures',
      'scales',
      'assessments',
      'report',
    ]) {
      expect(service).toMatch(new RegExp(`key: "${key}"`));
    }
    // 非法维度要报错
    expect(service).toMatch(/内容维度不正确/);
  });

  it('默认全部可见，缺省项补成 visible=true', () => {
    expect(service).toMatch(/visible: row \? bool\(row\.visible\) : true/);
    // 缺省不可见是危险的：不可见项必须显式设置
    expect(service).not.toMatch(/visible: row \? bool\(row\.visible\) : false/);
  });

  it('家长看不到被关掉的内容，只得到一句说明', () => {
    expect(service).toMatch(/hidden_scopes: \[\.\.\.hidden\]/);
    // 各维度都按 visible 裁剪
    for (const scope of ['projects', 'records', 'contributions', 'failures', 'scales', 'assessments']) {
      expect(service).toContain(`can("${scope}")`);
    }
  });
});

describe('家长端反馈回传 · 回执', () => {
  it('回执类型受控四种，不产生分数', () => {
    expect(service).toMatch(/FEEDBACK_KINDS/);
    for (const k of ['ack', 'praise', 'concern', 'suggest']) {
      expect(service).toMatch(new RegExp(`key: "${k}"`));
    }
    // 明确禁止总分类字段
    expect(service).not.toMatch(/total_score|satisfaction_score|总体评分/);
  });

  it('回执内容不能为空', () => {
    expect(service).toMatch(/请写点什么/);
    expect(service).toMatch(/if \(!content\) throw Errors\.validation/);
  });

  it('停用或过期的链接不能再提交回执', () => {
    expect(service).toMatch(/该链接已停用，无法提交回执/);
    expect(service).toMatch(/该链接已过期/);
  });

  it('家长端凭 token 提交，不需要账号', () => {
    expect(controller).toMatch(/@Post\("public\/:token\/feedback"\)/);
    expect(service).toMatch(/async submitFeedback\(token: string/);
  });
});

describe('家长端反馈回传 · 有效期与停用', () => {
  it('停用不删链接，可以恢复', () => {
    expect(service).toMatch(/停用不删链接/);
    expect(service).toMatch(/disabled_reason/);
    expect(service).toMatch(/enabled = COALESCE/);
    // 恢复路径：enabled 可以被重新设为 true（body 里传 enabled: true 即可）
    expect(service).toMatch(/enabled = COALESCE\(\$\{enabled \?\? null\}, enabled\)/);
  });

  it('到期后家长打开会被拦下，且提示怎么处理', () => {
    expect(service).toMatch(/该链接已过期，如需继续查看请联系班主任/);
    expect(service).toMatch(/该订阅已关闭，如需恢复请联系班主任/);
  });

  it('记录家长最近一次查看时间', () => {
    expect(service).toMatch(/last_viewed_at = now\(\)/);
  });
});

describe('家长端反馈回传 · 前端', () => {
  it('家长简报页有回执输入区', () => {
    expect(digestPage).toMatch(/给老师留一句话/);
    expect(digestPage).toMatch(/sendFeedback/);
    expect(digestPage).toMatch(/parentFeedbackApi\.submitFeedback/);
    // 四种回执类型
    for (const label of ['看过了', '想说两句', '有点疑问', '提个建议']) {
      expect(digestPage).toMatch(new RegExp(label));
    }
  });

  it('家长页说明「只做沟通，不打分」', () => {
    expect(digestPage).toMatch(/不做任何评价结论|不打分/);
  });

  it('教师/学生面板有可见范围与回执入口', () => {
    expect(familyPanel).toMatch(/家长可见范围/);
    expect(familyPanel).toMatch(/家长回执/);
    expect(familyPanel).toMatch(/设置家长链接有效期/);
    expect(familyPanel).toMatch(/停用家长链接/);
    // 停用与删除是两件事
    expect(familyPanel).toMatch(/停用不是删除/);
  });
});
