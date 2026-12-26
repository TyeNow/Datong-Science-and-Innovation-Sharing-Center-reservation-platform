/**
 * V2.6.7 · 内容渲染的两个纵深防御缺口
 *
 * 1) 实验记录附件：上传时 mimeType 来自客户端 multipart 头，读取接口又是
 *    `inline`。一个 `.txt` 若声明 `text/html`，浏览器会按 HTML 执行里面的
 *    脚本 —— 存储型 XSS。修法：读时按扩展名重新派生安全 MIME。
 * 2) 成果富文本：写库时清洗过，但历史数据 / 绕过 API 的写入可能没洗。
 *    前端把 body_html 直接 dangerouslySetInnerHTML，所以读时也要洗一遍。
 *    cleanBlocks 一直都是读时清洗，body_html 以前不对称。
 */
import { safeAttachmentMime } from '../../src/modules/v2/v2.service';
import { cleanRichText } from '../../src/common/utils/rich-text';
import { readFileSync } from 'fs';
import { join } from 'path';

const API_ROOT = join(__dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(API_ROOT, ...p), 'utf8');

describe('附件下载 · Content-Type 由扩展名派生', () => {
  it('声明成 text/html 的 .txt 不会以 HTML 类型返回', () => {
    // 关键回归：这是攻击者上传时声明的 MIME，绝不能出现在读路径里
    expect(safeAttachmentMime('notes.txt')).not.toMatch(/html/i);
    expect(safeAttachmentMime('notes.txt')).toBe('text/plain; charset=utf-8');
  });

  it('所有允许的附件扩展名都映射到非 HTML 类型', () => {
    const extList = ['.doc', '.docx', '.xls', '.xlsx', '.pdf', '.txt', '.csv',
      '.png', '.jpg', '.jpeg', '.webp', '.gif'];
    for (const ext of extList) {
      const mime = safeAttachmentMime(`upload${ext}`);
      expect(mime).not.toMatch(/html|javascript|svg/i);
      expect(mime).not.toBe('application/octet-stream');
    }
  });

  it('未知 / 伪装扩展名一律二进制下载', () => {
    for (const name of ['page.html', 'x.svg', 'evil.txt.exe', 'noext', '../../etc/passwd']) {
      expect(safeAttachmentMime(name)).toBe('application/octet-stream');
    }
  });

  it('扩展名大小写不敏感', () => {
    expect(safeAttachmentMime('PHOTO.PNG')).toBe('image/png');
    expect(safeAttachmentMime('REPORT.TXT')).toBe('text/plain; charset=utf-8');
  });

  it('读路径确实调用 safeAttachmentMime，不再使用 a.mimeType', () => {
    const src = read('src', 'modules', 'v2', 'v2.service.ts');
    const readAttachment = src.slice(
      src.indexOf('async readAttachment('),
      src.indexOf('async deleteAttachment('),
    );
    expect(readAttachment).toContain('safeAttachmentMime(a.fileName)');
    expect(readAttachment).not.toContain('a.mimeType');
  });
});

describe('成果富文本 · 读时清洗历史数据', () => {
  it('未清洗历史数据里的 script/onerror 在读时被剥除', () => {
    const dirty = '<p>标题</p><script>alert(1)</script><img src="x" onerror="alert(2)">';
    const clean = cleanRichText(dirty);
    expect(clean).not.toMatch(/<script/i);
    expect(clean).not.toMatch(/onerror/i);
    expect(clean).toContain('<p>标题</p>');
  });

  it('清洗是幂等的：已合规内容再洗一次不变', () => {
    const once = cleanRichText('<p>正常<strong>文本</strong></p>');
    expect(cleanRichText(once)).toBe(once);
  });

  it('toPublic 在输出 body_html 时调用 cleanHtml', () => {
    const src = read('src', 'modules', 'showcases', 'showcases.service.ts');
    const toPublic = src.slice(src.indexOf('function toPublic('), src.indexOf('function toOwned('));
    expect(toPublic).toContain('cleanHtml(row.bodyHtml');
  });
});
