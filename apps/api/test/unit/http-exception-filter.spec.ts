/**
 * HTTP 异常过滤器 · 错误提示文案
 *
 * 回归：学生误请求不存在的路由（如 GET /notifications/:id）时，
 * NestJS 默认返回 "Cannot GET /api/v1/notifications/0000…"，经脱敏后变成
 * 「Cannot GET 路径数据/0000…」这种半截机器话，用户看不懂。
 * 框架级 404 应返回统一中文提示，业务 404 保留具体原因。
 */
import { ArgumentsHost, HttpException, HttpStatus } from '@nestjs/common';
import { HttpExceptionFilter } from '../../src/common/filters/http-exception.filter';

function makeHost() {
  const json = jest.fn();
  const setHeader = jest.fn();
  const res = { status: jest.fn(() => ({ json })), setHeader };
  const host = {
    switchToHttp: () => ({ getResponse: () => res }),
  } as unknown as ArgumentsHost;
  return { host, res, json };
}

describe('HTTP 异常过滤器 · 404 文案', () => {
  const filter = new HttpExceptionFilter();

  it('框架默认 404（路由不存在）返回统一中文提示，不泄漏路径', () => {
    const { host, res, json } = makeHost();
    const ex = new HttpException('Cannot GET /api/v1/notifications/00000000-0000-0000-0000-000000000000', HttpStatus.NOT_FOUND);
    filter.catch(ex, host);
    expect(res.status).toHaveBeenCalledWith(404);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 40401, message: '请求的功能不存在' }),
    );
  });

  it('业务 404 保留人话原因（如「成果不存在」）', () => {
    const { host, json } = makeHost();
    const ex = new HttpException('成果不存在', HttpStatus.NOT_FOUND);
    filter.catch(ex, host);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 40401, message: '成果不存在' }),
    );
  });

  it('其它框架动词的 404 也统一文案', () => {
    for (const verb of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const { host, json } = makeHost();
      filter.catch(new HttpException(`Cannot ${verb} /api/v1/x`, HttpStatus.NOT_FOUND), host);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ message: '请求的功能不存在' }),
      );
    }
  });

  it('body-parser PayloadTooLargeError（非 HttpException 实例）返回 413 而不是 500', () => {
    const { host, res, json } = makeHost();
    const payloadErr = Object.assign(new Error('request entity too large'), {
      status: 413,
      statusCode: 413,
      type: 'entity.too.large',
    });
    filter.catch(payloadErr, host);
    expect(res.status).toHaveBeenCalledWith(413);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 41301 }),
    );
  });

  it('body-parser 其他带 status 的 4xx 错误不落入 500', () => {
    const { host, res, json } = makeHost();
    const err = Object.assign(new Error('request aborted'), { status: 400, type: 'request.aborted' });
    filter.catch(err, host);
    expect(res.status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ code: 40001 }));
  });
});
