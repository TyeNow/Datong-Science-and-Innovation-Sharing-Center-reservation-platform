/**
 * V2.6.4 · 学生成果「申请公开」的状态机（前端侧契约）
 *
 * 这些断言回答的是「学生看到的与老师操作的，是不是同一套口径」：
 *  - 四种公开申请状态各自的中文说法与配色；
 *  - 谁能申请、谁能撤回、谁能审核；
 *  - 驳回原因只在「已驳回」时展示给学生；
 *  - 含未成年人且授权未核验时，审核人拿不到「互联网公开」这一档。
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APPROVED_VISIBILITY,
  canCancelPublicRequest,
  canRequestPublic,
  canReviewPublic,
  publicRequestColor,
  publicRequestLabel,
  publicRequestState,
  rejectNoteToShow,
  visibilityOptionsFor,
} from './showcase-public';

describe('公开申请状态', () => {
  it('四种状态各有说法，未知值按「未申请」兜底', () => {
    expect(publicRequestLabel('none')).toBe('未申请公开');
    expect(publicRequestLabel('pending')).toBe('待审核');
    expect(publicRequestLabel('approved')).toBe('已通过');
    expect(publicRequestLabel('rejected')).toBe('已驳回');
    expect(publicRequestLabel(undefined)).toBe('未申请公开');
    expect(publicRequestLabel('乱写的')).toBe('未申请公开');
    expect(publicRequestState('pending')).toBe('pending');
    expect(publicRequestState(null)).toBe('none');
  });

  it('每种状态一个固定配色，界面与接口口径一致', () => {
    expect(publicRequestColor('none')).toBe('default');
    expect(publicRequestColor('pending')).toBe('gold');
    expect(publicRequestColor('approved')).toBe('green');
    expect(publicRequestColor('rejected')).toBe('red');
  });
});

describe('谁能做什么', () => {
  it('学生可以在「未申请」与「已驳回」后发起申请', () => {
    expect(canRequestPublic('none')).toBe(true);
    expect(canRequestPublic('rejected')).toBe(true);
    // 待审核时不许重复提交，已通过时不许再申请
    expect(canRequestPublic('pending')).toBe(false);
    expect(canRequestPublic('approved')).toBe(false);
  });

  it('只有「待审核」能撤回', () => {
    expect(canCancelPublicRequest('pending')).toBe(true);
    expect(canCancelPublicRequest('none')).toBe(false);
    expect(canCancelPublicRequest('approved')).toBe(false);
    expect(canCancelPublicRequest('rejected')).toBe(false);
  });

  it('只有「待审核」能审核', () => {
    expect(canReviewPublic('pending')).toBe(true);
    expect(canReviewPublic('none')).toBe(false);
    expect(canReviewPublic('approved')).toBe(false);
    expect(canReviewPublic('rejected')).toBe(false);
  });
});

describe('驳回原因怎么展示给学生', () => {
  it('已驳回且写了原因才展示', () => {
    expect(rejectNoteToShow('rejected', '含未授权人像')).toBe('含未授权人像');
    // 驳回了但没写原因：不能给一个空框让学生猜
    expect(rejectNoteToShow('rejected', '   ')).toBeNull();
    expect(rejectNoteToShow('rejected', null)).toBeNull();
  });

  it('待审核 / 已通过时不叫「驳回原因」，那一列装的是申请说明', () => {
    expect(rejectNoteToShow('pending', '我想公开给学弟学妹')).toBeNull();
    expect(rejectNoteToShow('approved', '我想公开给学弟学妹')).toBeNull();
    expect(rejectNoteToShow('none', '任意备注')).toBeNull();
  });
});

describe('审核通过时的可见性档位', () => {
  it('默认落在校内可见，不主动把学生成果推到更广的范围', () => {
    expect(DEFAULT_APPROVED_VISIBILITY).toBe('school_only');
  });

  it('含未成年人且授权未核验时，不给「互联网公开」这一档', () => {
    const values = visibilityOptionsFor(true, 'unverified').map((o) => o.value);
    expect(values).not.toContain('internet_public');
    expect(values).toContain('school_only');
    expect(values).toContain('campus_network_readonly');
  });

  it('不含未成年人或授权已核验时，三档都在', () => {
    expect(visibilityOptionsFor(false, 'unverified').map((o) => o.value)).toContain('internet_public');
    expect(visibilityOptionsFor(true, 'verified').map((o) => o.value)).toContain('internet_public');
  });
});
