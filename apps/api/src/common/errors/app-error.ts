export class AppError extends Error {
  constructor(
    public readonly code: number,
    message: string,
    public readonly httpStatus: number,
    public readonly data: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "AppError";
  }
}

export const Errors = {
  validation: (message: string, data: Record<string, unknown> = {}) =>
    new AppError(40001, message, 400, data),
  unauthorized: (message = "未登录或会话无效") =>
    new AppError(40101, message, 401),
  forbidden: (message = "角色不足", data: Record<string, unknown> = {}) =>
    new AppError(40301, message, 403, data),
  notFound: (message = "资源不存在") => new AppError(40401, message, 404),
  occupancy: (message = "该实验室此时段已被占用") =>
    new AppError(40909, message, 409),
  courseFull: (message = "名额已满") => new AppError(40910, message, 409),
  alreadyEnrolled: (message = "已报名或已候补") =>
    new AppError(40911, message, 409),
  conflict: (message: string, reason?: string) =>
    new AppError(40912, message, 409, reason ? { reason } : {}),
  idempotencyMismatch: (message = "幂等键已用于不同请求") =>
    new AppError(40913, message, 409),
  idempotencyProcessing: (message = "相同请求仍在处理") =>
    new AppError(40914, message, 409),
  roomCodeExists: (message = "房间编码已存在") =>
    new AppError(40915, message, 409),
  importRate: (message = "导入或导出次数过多") =>
    new AppError(42901, message, 429),
  loginRate: (message = "登录失败次数过多") =>
    new AppError(42902, message, 429),
  wxNotConfigured: (message = "小程序登录尚未在服务端启用") =>
    new AppError(50301, message, 503),
  /** 维护模式：不是故障，是预期内的暂不可用，语义上要与 500 区分开 */
  serviceUnavailable: (message = "系统正在维护，请稍后再试。") =>
    new AppError(50302, message, 503),
  wxCodeInvalid: (message = "微信登录凭证无效，请重新进入小程序") =>
    new AppError(40102, message, 401),
  internal: (message = "服务器内部错误") => new AppError(50000, message, 500),
};
