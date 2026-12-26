import { Injectable } from "@nestjs/common";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "crypto";
import { jwtSecret } from "../../common/config/env";
import { Errors } from "../../common/errors/app-error";
import { PrismaService } from "../../common/prisma/prisma.service";
import { SharedRateLimiter } from "../../common/utils/rate-limit";
import { AI_PROVIDERS, DEFAULT_SYSTEM_PROMPT, findProvider } from "./ai-providers";
import { AiChatDto, AiConfigDto, AiModelsDto, ChatMessage } from "./dto/ai.dto";

/** 全局单行配置，固定主键避免并发产生多行 */
const CONFIG_ID = "00000000-0000-4000-8000-0000000000a1";
const chatLimiter = new SharedRateLimiter("ai-chat", 60 * 1000, 12);
const DEFAULT_WELCOME = "你好，我是科创助手。关于实验室预约、开放课和成果展示，都可以问我。";
const DEFAULT_QUICK_ASKS = ["如何预约实验室？", "开放实验课怎么报名？", "学生注册要审核吗？"];

/** 后台按换行存预设问题；为空或未配置时回退到默认三条 */
function parseQuickAsks(raw: string | null | undefined): string[] {
  if (!raw) return DEFAULT_QUICK_ASKS;
  const list = raw.split("\n").map((s) => s.trim()).filter(Boolean).slice(0, 8);
  return list.length ? list : DEFAULT_QUICK_ASKS;
}

/** API KEY 用 JWT_SECRET 派生的密钥做 AES-256-GCM 加密；接口永不回明文。 */
function cipherKey(): Buffer {
  return createHash("sha256").update(jwtSecret()).digest();
}

function encrypt(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", cipherKey(), iv);
  const enc = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return [iv.toString("base64"), c.getAuthTag().toString("base64"), enc.toString("base64")].join(".");
}

function decrypt(payload: string | null): string | null {
  if (!payload) return null;
  try {
    const [ivB64, tagB64, dataB64] = payload.split(".");
    const d = createDecipheriv("aes-256-gcm", cipherKey(), Buffer.from(ivB64, "base64"));
    d.setAuthTag(Buffer.from(tagB64, "base64"));
    return Buffer.concat([d.update(Buffer.from(dataB64, "base64")), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function endpoint(baseUrl: string, protocol: "openai" | "anthropic"): string {
  const b = baseUrl.replace(/\/+$/, "");
  if (protocol === "anthropic") {
    return /\/v1\/messages$/.test(b) ? b : `${b}/v1/messages`;
  }
  return /\/chat\/completions$/.test(b) ? b : `${b}/chat/completions`;
}

@Injectable()
export class AiService {
  constructor(private readonly prisma: PrismaService) {}

  providers() {
    return AI_PROVIDERS;
  }

  private async row() {
    return this.prisma.aiConfig.findUnique({ where: { id: CONFIG_ID } });
  }

  /** 首页用：是否可用 + 欢迎语，绝不含密钥；未启用时不暴露内部模型配置 */
  async status() {
    const row = await this.row();
    const enabled = Boolean(row?.enabled && row.apiKeyCipher);
    const preset = enabled && row ? findProvider(row.provider) : undefined;
    return {
      enabled,
      // 前端据此展示登录引导；真正的拦截在 /ai/chat 的鉴权守卫上
      requires_login: true,
      provider: enabled ? (row?.provider ?? "") : "",
      provider_name: preset?.name ?? "",
      model: enabled ? (row?.model ?? "") : "",
      welcome: row?.welcome || DEFAULT_WELCOME,
      quick_asks: parseQuickAsks(row?.quickAsks),
    };
  }

  /** 管理后台用：脱敏配置，只回显 KEY 尾号 */
  async config() {
    const row = await this.row();
    return {
      provider: row?.provider ?? "deepseek",
      model: row?.model ?? "",
      base_url: row?.baseUrl ?? "",
      enabled: Boolean(row?.enabled),
      has_api_key: Boolean(row?.apiKeyCipher),
      api_key_hint: row?.apiKeyHint ?? "",
      system_prompt: row?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT,
      welcome: row?.welcome ?? "",
      quick_asks: parseQuickAsks(row?.quickAsks),
      updated_at: row?.updatedAt ?? null,
    };
  }

  async saveConfig(dto: AiConfigDto) {
    const existing = await this.row();
    const provider = dto.provider || existing?.provider || "deepseek";
    const preset = findProvider(provider);
    const baseUrl = dto.base_url !== undefined ? dto.base_url.trim() : (preset?.base_url || existing?.baseUrl || "");
    const model = dto.model !== undefined ? dto.model.trim() : (preset?.models[0] || existing?.model || "");
    const enabled = dto.enabled !== undefined ? dto.enabled : Boolean(existing?.enabled);

    let apiKeyCipher = existing?.apiKeyCipher ?? null;
    let apiKeyHint = existing?.apiKeyHint ?? null;
    if (dto.clear_api_key) {
      apiKeyCipher = null;
      apiKeyHint = null;
    } else if (dto.api_key && dto.api_key.trim()) {
      const key = dto.api_key.trim();
      apiKeyCipher = encrypt(key);
      apiKeyHint = key.length > 4 ? `••••${key.slice(-4)}` : "••••";
    }
    const finalEnabled = dto.clear_api_key ? false : enabled;
    if (finalEnabled && (!apiKeyCipher || !baseUrl || !model)) {
      throw Errors.validation("启用前请填好 API KEY、API 地址与模型");
    }

    const data = {
      provider,
      model,
      baseUrl,
      apiKeyCipher,
      apiKeyHint,
      enabled: finalEnabled,
      systemPrompt: dto.system_prompt !== undefined ? dto.system_prompt : (existing?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT),
      welcome: dto.welcome !== undefined ? dto.welcome : (existing?.welcome ?? ""),
      quickAsks:
        dto.quick_asks !== undefined
          ? dto.quick_asks.map((s) => s.trim()).filter(Boolean).slice(0, 8).join("\n")
          : (existing?.quickAsks ?? null),
    };
    await this.prisma.aiConfig.upsert({
      where: { id: CONFIG_ID },
      create: { id: CONFIG_ID, ...data },
      update: data,
    });
    return this.config();
  }

  /**
   * 从模型厂商拉取可用模型列表，供后台「选择模型」直接使用。
   * 密钥优先用本次临时填入的，否则用服务器已保存的密文；明文永不回传前端。
   */
  async models(dto: AiModelsDto) {
    const row = await this.row();
    const apiKey = dto.api_key?.trim() || decrypt(row?.apiKeyCipher ?? null);
    if (!apiKey) throw Errors.validation("请先填写 API KEY（可临时填入），或先保存已有密钥");
    const baseUrl = (dto.base_url?.trim() || row?.baseUrl || "").replace(/\/+$/, "");
    if (!baseUrl) throw Errors.validation("请先填写 API 地址");
    const protocol = findProvider(dto.provider || row?.provider || "custom")?.protocol ?? "openai";
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (protocol === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
    }

    // 各厂商路径不统一：OpenAI 系常见 /v1/models，也有厂商直接提供 /models。
    // 依次尝试，第一个返回 2xx 的即视为有效，避免换个厂商就拉不到模型。
    // 候选必须包含「填什么地址就试什么地址」：管理员把地址填成带 /v1 的前缀时，
    // 真正可用的就是 {前缀}/models，只按根目录拼会漏掉。
    const root = baseUrl.replace(/\/v1$/, "").replace(/\/+$/, "");
    const urls = [
      ...(/\/models$/.test(baseUrl) ? [baseUrl] : []),
      `${baseUrl}/models`,
      `${root}/v1/models`,
      `${root}/models`,
    ].filter((u, i, arr) => arr.indexOf(u) === i);
    let text = "";
    let usedUrl = "";
    let lastError = "";
    for (const url of urls) {
      try {
        const res = await fetch(url, { method: "GET", headers, signal: AbortSignal.timeout(12000) });
        const body = await res.text();
        if (res.ok) {
          text = body;
          usedUrl = url;
          break;
        }
        lastError = `${res.status}: ${body.slice(0, 120)}`;
      } catch {
        lastError = "连接超时或网络不可达";
      }
    }
    if (!text) {
      // 用 validation 而不是 internal：这是管理员填错地址/密钥，5xx 会被全局过滤器脱敏成
      // 「服务器内部错误」，管理员就看不到「哪个地址没通」这类可操作的中文提示了。
      throw Errors.validation(
        `未能从厂商获取模型列表（${lastError || "厂商未响应"}）；请检查 API 地址与密钥，也可直接手动填写模型名`,
      );
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text) as unknown;
    } catch {
      throw Errors.validation("厂商返回的内容无法解析成模型列表，请检查 API 地址是否填对");
    }
    // 各厂商字段名不统一：OpenAI 系是 {data:[{id}]}，有的厂商是 {models:[...]}，
    // 也有的直接把数组放在顶层。逐个兼容，避免换个厂商就解析不出模型名。
    const source = Array.isArray(payload)
      ? payload
      : ((payload as { data?: unknown; models?: unknown })?.data ??
        (payload as { models?: unknown })?.models ??
        []);
    const raw = (Array.isArray(source) ? source : []) as Array<
      { id?: string; name?: string; model?: string } | string
    >;
    const ids = raw
      .map((x) => (typeof x === "string" ? x : x.id || x.name || x.model || ""))
      .filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 120);
    const models = [...new Set(ids)].sort().slice(0, 100);
    if (!models.length) throw Errors.validation("该厂商未返回可用模型，可直接手动填写模型名");
    return { models, url: usedUrl };
  }

  /** 登录后对话：服务端代理上游模型，密钥不出服务器；鉴权由全局守卫保证。 */
  async chat(dto: AiChatDto, subject: string) {
    const hit = await chatLimiter.hit(subject || "anonymous");
    if (!hit.allowed) throw Errors.loginRate("提问太频繁，请稍后再试");

    const row = await this.row();
    if (!row?.enabled || !row.apiKeyCipher) {
      throw Errors.validation("AI 助手尚未启用，请联系管理员在后台配置");
    }
    const apiKey = decrypt(row.apiKeyCipher);
    if (!apiKey) throw Errors.internal("API KEY 解密失败，请在后台重新填写");

    const messages: ChatMessage[] = (dto.messages || [])
      .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-12)
      .map((m) => ({ role: m.role as ChatMessage["role"], content: m.content.slice(0, 4000) }));
    if (!messages.length || messages[messages.length - 1].role !== "user") {
      throw Errors.validation("请填写问题");
    }

    const preset = findProvider(row.provider);
    const protocol = preset?.protocol ?? "openai";
    const url = endpoint(row.baseUrl, protocol);
    const system = row.systemPrompt || DEFAULT_SYSTEM_PROMPT;
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    let body: unknown;

    if (protocol === "anthropic") {
      headers["x-api-key"] = apiKey;
      headers["anthropic-version"] = "2023-06-01";
      body = { model: row.model, max_tokens: 1024, system, messages };
    } else {
      headers.Authorization = `Bearer ${apiKey}`;
      body = {
        model: row.model,
        messages: [{ role: "system", content: system }, ...messages],
        temperature: 0.4,
        max_tokens: 1024,
      };
    }

    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(45000),
      });
    } catch {
      throw Errors.internal("连接模型服务超时，请稍后重试或检查 API 地址");
    }
    const text = await res.text();
    if (!res.ok) throw Errors.internal(`模型服务返回 ${res.status}，请检查 API 地址、模型名与密钥：${text.slice(0, 180)}`);

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw Errors.internal("模型服务返回了无法解析的内容");
    }
    const content =
      (payload.choices as Array<{ message?: { content?: string } }> | undefined)?.[0]?.message?.content ||
      (payload.content as Array<{ text?: string }> | undefined)?.[0]?.text ||
      "";
    if (!content) throw Errors.internal("模型未返回内容，请换个问法或检查模型名");
    return { content, model: row.model, provider: row.provider };
  }
}
