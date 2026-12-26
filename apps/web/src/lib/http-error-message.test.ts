import { describe, expect, it } from 'vitest';
import { mapErrorMessage } from './http';

/**
 * 42901 被导入导出限流与全局请求限流共用。前端必须优先展示后端返回的
 * message，否则普通列表接口被限流时会误报「导出过于频繁」。
 */
describe('mapErrorMessage · 42901 限流文案', () => {
  it('全局限流返回后端 message 时，按后端文案展示', () => {
    expect(mapErrorMessage(42901, '请求过于频繁，请稍后再试')).toBe('请求过于频繁，请稍后再试');
  });

  it('导入导出限流返回后端 message 时，按后端文案展示', () => {
    expect(mapErrorMessage(42901, '导入或导出次数过多')).toBe('导入或导出次数过多');
  });

  it('后端未给 message 时回落为通用文案，而非「导出过于频繁」', () => {
    const msg = mapErrorMessage(42901, '请求失败');
    expect(msg).not.toBe('导出过于频繁');
    expect(msg).toBeTruthy();
  });

  it('其它错误码映射不受影响', () => {
    expect(mapErrorMessage(40101, '')).toBe('登录已失效，请重新登录');
    expect(mapErrorMessage(40401, '')).toBe('记录不存在');
  });
});
