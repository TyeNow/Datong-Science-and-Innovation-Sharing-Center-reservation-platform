/**
 * 学生下拉候选的公共处理。
 *
 * 抽到 lib 是为了让「显示成什么样」「哪些行该被留下」这些纯逻辑能被单测覆盖，
 * 组件里只负责发请求与渲染。
 */

export type StudentSearchRow = {
  id: string;
  /** 登录账号；学生账号本身是「班级 姓名」 */
  principal: string;
  name: string;
  /** 班级快照，可能为空 */
  class_name?: string | null;
};

export type StudentOption = { value: string; label: string };

/**
 * 候选项显示成「姓名（班级 / 学号）」。
 *
 * 只显示姓名分不清人：全校同名很多，老师要的是「哪个班的那个学生」。
 * 学生账号本身就是「班级 姓名」，这时班级信息已在账号里，重复拼一遍反而更乱，
 * 所以只留班级；账号与班级无关（纯学号）时，两者都显示出来。
 */
export function studentOptionLabel(row: StudentSearchRow): string {
  const name = row.name.trim();
  const principal = row.principal.trim();
  const className = (row.class_name ?? "").trim();
  let tag = principal;
  if (className) {
    tag = principal.startsWith(className) ? className : `${className} / ${principal}`;
  }
  return tag ? `${name}（${tag}）` : name;
}

/** 接口返回的原始行转成 antd Select 需要的 { value, label }。 */
export function toStudentOptions(rows: StudentSearchRow[]): StudentOption[] {
  return rows.map((r) => ({ value: r.id, label: studentOptionLabel(r) }));
}

/**
 * 关键词规整：空串表示「不筛选」，由服务端返回默认名单。
 * 前端不再自己判断「至少两个字符」，否则用户打一个字就看到空列表。
 */
export function studentSearchKeyword(input: string): string {
  return input.trim();
}

/**
 * 下拉该向服务端要什么。
 *
 * 组件挂载时先要默认名单（isDefault），聚焦后有输入才按关键词搜。
 * 把这个判断做成纯函数，才能在单测里断言「打开就有数据」这条行为。
 */
export function studentSearchRequest(input: string): { q: string; isDefault: boolean } {
  const q = studentSearchKeyword(input);
  return { q, isDefault: q.length === 0 };
}
