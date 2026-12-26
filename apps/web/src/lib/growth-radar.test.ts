/**
 * V2.9.8 · 六维成长雷达纯函数（lib/growth-radar）
 *
 * 锁住三类问题，都是旧版实际出现过的：
 *  1. 未评价（null）被当成 0 —— 画出一个缩在圆心的「L0」假多边形，看起来像
 *     「学生各维都是最低档」；正确行为：整个主体都没评时不画，部分维度未评时按 0 收口并标 partial。
 *  2. 维度号 'L3' / 'l3' / 3 / 空串 解析 —— 空串必须是 null（未评），不能落到 0。
 *  3. 标签截断 —— 「问题提出与假设建构」旧版被截成「问题提出与假设…」，现在要能两行展示。
 */
import { describe, expect, it } from 'vitest';
import {
  levelLabel,
  levelNo,
  radarCoverage,
  radarSeriesPoints,
  seriesIsPartial,
  textWidthEm,
  wrapLabel,
} from './growth-radar';

const D = (key: string, teacher: string | null = null, self: string | null = null, peer: string | null = null) => ({
  key,
  label: key,
  teacher,
  self,
  peer,
});

describe('等级解析', () => {
  it('合法等级解析为 1..4', () => {
    expect(levelNo('L1')).toBe(1);
    expect(levelNo('L4')).toBe(4);
    expect(levelNo('l3')).toBe(3);
    expect(levelNo('3')).toBe(3);
    expect(levelNo(2)).toBe(2);
  });

  it('空值 / 非法值返回 null（未评价），不能压成 0', () => {
    expect(levelNo(null)).toBeNull();
    expect(levelNo(undefined)).toBeNull();
    expect(levelNo('')).toBeNull();
    expect(levelNo('L0')).toBeNull();
    expect(levelNo('L5')).toBeNull();
    expect(levelNo('随便')).toBeNull();
  });

  it('等级展示文本带等级名', () => {
    expect(levelLabel('L3')).toBe('L3 熟练');
    expect(levelLabel(null)).toBeNull();
  });
});

describe('雷达轮廓', () => {
  it('一个主体全未评 → points 为 null，不画假多边形', () => {
    const dims = [D('D1'), D('D2'), D('D3'), D('D4'), D('D5'), D('D6')];
    expect(radarSeriesPoints(dims, 'teacher')).toBeNull();
  });

  it('部分维度有评价 → 未评维度为 null（前端按 0 收口并标 partial）', () => {
    const dims = [D('D1', 'L3'), D('D2'), D('D3', 'L2')];
    expect(radarSeriesPoints(dims, 'teacher')).toEqual([3, null, 2]);
    expect(seriesIsPartial(dims, 'teacher')).toBe(true);
    expect(seriesIsPartial(dims, 'peer')).toBe(false);
  });

  it('无维度时返回 null，有维度才有数组', () => {
    expect(radarSeriesPoints([], 'teacher')).toBeNull();
  });

  it('覆盖率：每主体已评维度数 / 总数', () => {
    const dims = [D('D1', 'L3', null, 'L2'), D('D2', 'L4', 'L1', null), D('D3')];
    const c = radarCoverage(dims);
    expect(c.teacher).toEqual({ total: 3, rated: 2 });
    expect(c.self).toEqual({ total: 3, rated: 1 });
    expect(c.peer).toEqual({ total: 3, rated: 1 });
  });
});

describe('标签换行', () => {
  it('短标签原样保留', () => {
    expect(wrapLabel('流畅性')).toEqual(['流畅性']);
  });

  it('长标签按「与」拆两行，不截断', () => {
    const out = wrapLabel('问题提出与假设建构', 7.5);
    expect(out.length).toBe(2);
    expect(out.join('')).toBe('问题提出与假设建构');
  });

  it('无连接词的长标签按字数对折', () => {
    const lines = wrapLabel('证据与推理论证', 7.5);
    expect(lines.join('')).toBe('证据与推理论证');
    expect(lines.every((l) => textWidthEm(l) <= 7.5)).toBe(true);
  });
});
