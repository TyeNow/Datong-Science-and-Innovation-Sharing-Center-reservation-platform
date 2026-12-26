/**
 * 模型提供商预设。
 * 设计目标：管理员在后台只需「选提供商 → 选模型 → 填 API KEY」，
 * API 地址由预设自动带出（仍可手动改），不需要自己去查接口地址和模型名。
 * 厂商若调整了地址，直接在后台覆盖 base_url 即可，无需改代码。
 */
export type AiProviderPreset = {
  id: string;
  name: string;
  base_url: string;
  protocol: "openai" | "anthropic";
  models: string[];
  /** 获取 API KEY 的控制台地址，后台直接给链接 */
  key_url: string;
  note?: string;
};

export const AI_PROVIDERS: AiProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek 深度求索",
    base_url: "https://api.deepseek.com",
    protocol: "openai",
    models: ["deepseek-chat", "deepseek-reasoner"],
    key_url: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "zhipu",
    name: "智谱 GLM",
    base_url: "https://open.bigmodel.cn/api/paas/v4",
    protocol: "openai",
    models: ["glm-4-flash", "glm-4-air", "glm-4-plus", "glm-4.5-flash"],
    key_url: "https://bigmodel.cn/usercenter/apikeys",
  },
  {
    id: "moonshot",
    name: "月之暗面 Kimi",
    base_url: "https://api.moonshot.cn/v1",
    protocol: "openai",
    models: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
    key_url: "https://platform.moonshot.cn/console/api-keys",
  },
  {
    id: "qwen",
    name: "阿里通义千问",
    base_url: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    protocol: "openai",
    models: ["qwen-plus", "qwen-turbo", "qwen-max", "qwen3-8b"],
    key_url: "https://bailian.console.aliyun.com/",
  },
  {
    id: "openai",
    name: "OpenAI",
    base_url: "https://api.openai.com/v1",
    protocol: "openai",
    models: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"],
    key_url: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    name: "Anthropic Claude",
    base_url: "https://api.anthropic.com",
    protocol: "anthropic",
    models: ["claude-3-5-sonnet-latest", "claude-3-5-haiku-latest", "claude-3-7-sonnet-latest"],
    key_url: "https://console.anthropic.com/settings/keys",
    note: "使用 Anthropic 原生消息协议，无需 /v1 兼容层",
  },
  {
    id: "custom",
    name: "自定义（OpenAI 兼容）",
    base_url: "",
    protocol: "openai",
    models: [],
    key_url: "",
    note: "填写完整的 API 地址前缀（到 /v1），模型名手动输入",
  },
];

export function findProvider(id: string): AiProviderPreset | undefined {
  return AI_PROVIDERS.find((p) => p.id === id);
}

export const DEFAULT_SYSTEM_PROMPT =
  "你是「成都市第二十中学校 · 大同科创共享中心」的智能助手。回答要简洁、准确、严谨，使用简体中文。" +
  "主要帮助师生了解实验室预约流程、开放实验课、成果展示与账号注册规则。" +
  "不确定的具体数据（预约状态、审核结果、库存数量）不要编造，请提示用户登录系统查询或联系实验员。" +
  "不讨论与学校科创工作无关的话题，不生成任何未成年人的个人隐私信息。";
