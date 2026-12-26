import { Alert, AutoComplete, Button, Form, Input, Select, Spin, Switch, message } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { aiApi } from '../../services/resources';
import type { AiConfig, AiProvider } from '../../types/api';

/**
 * 自定义（OpenAI 兼容）厂商没有预设模型名，这里只给几个常见模型名当建议，
 * 真正的可用模型以「从模型厂商拉取」的结果为准。
 */
const CUSTOM_MODEL_SUGGESTIONS = ['gpt-4o-mini', 'gpt-4o', 'deepseek-chat', 'glm-4-flash', 'qwen-plus'];

/**
 * AI 助手设置。
 * 设计目标：管理员只去模型厂商拿 API KEY；提供商、模型、API 地址都由预设带出，可覆盖。
 */
export function AdminAiPage() {
  const [form] = Form.useForm();
  const [providers, setProviders] = useState<AiProvider[]>([]);
  const [saved, setSaved] = useState<AiConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [dynamicModels, setDynamicModels] = useState<string[]>([]);
  const [provider, setProvider] = useState<string>('deepseek');
  // 下拉里当前输入的词：候选为空时用来区分「没拉到模型」和「正在手输模型名」
  const [modelSearch, setModelSearch] = useState('');
  // 已填的模型名：下拉要始终把它算进候选，否则 antd 会因「过滤后为空」而锁死下拉
  const modelValue = Form.useWatch('model', form);

  useEffect(() => {
    Promise.all([aiApi.providers(), aiApi.config()])
      .then(([ps, cfg]) => {
        setProviders(ps);
        setSaved(cfg);
        setProvider(cfg.provider || 'deepseek');
        form.setFieldsValue({
          provider: cfg.provider || 'deepseek',
          model: cfg.model,
          base_url: cfg.base_url,
          enabled: cfg.enabled,
          welcome: cfg.welcome,
          system_prompt: cfg.system_prompt,
          quick_asks: cfg.quick_asks || [],
          api_key: '',
        });
      })
      .catch((e) => message.error(e instanceof Error ? e.message : '配置加载失败'))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const current = providers.find((p) => p.id === provider);

  /**
   * 下拉候选：厂商预设或刚拉取到的列表 + 当前已填的模型名。
   * 必须把已填值并进来，否则 antd 会把当前值当成搜索词做本地过滤，
   * 一旦该值不在候选里，过滤结果为空，下拉会被 rc-select 直接锁死（点了没反应）。
   */
  const modelOptions = useMemo(() => {
    const base = dynamicModels.length
      ? dynamicModels
      : current?.id === 'custom'
        ? CUSTOM_MODEL_SUGGESTIONS
        : current?.models || [];
    const all = [...base, modelValue].filter((m): m is string => typeof m === 'string' && m.length > 0);
    return Array.from(new Set(all)).map((m) => ({ value: m }));
  }, [dynamicModels, current, modelValue]);

  function onProviderChange(id: string) {
    setProvider(id);
    const preset = providers.find((p) => p.id === id);
    // 换厂商后上一家的模型列表就不适用了，先清掉，避免下拉里混着别家的模型名
    setDynamicModels([]);
    form.setFieldsValue({
      provider: id,
      base_url: preset?.base_url || '',
      model: preset?.models[0] || '',
    });
  }

  async function save() {
    const v = await form.validateFields();
    setSaving(true);
    try {
      const cfg = await aiApi.saveConfig({
        provider: v.provider,
        model: v.model,
        base_url: v.base_url,
        api_key: v.api_key || undefined,
        enabled: v.enabled,
        welcome: v.welcome || '',
        system_prompt: v.system_prompt || '',
        quick_asks: (v.quick_asks || []).slice(0, 8),
      });
      setSaved(cfg);
      form.setFieldValue('api_key', '');
      message.success('已保存；密钥只在服务器保存，不会下发到浏览器');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  async function clearKey() {
    setSaving(true);
    try {
      const cfg = await aiApi.saveConfig({ clear_api_key: true });
      setSaved(cfg);
      form.setFieldsValue({ enabled: false, api_key: '' });
      message.success('密钥已清除，助手已停用');
    } catch (e) {
      message.error(e instanceof Error ? e.message : '清除失败');
    } finally {
      setSaving(false);
    }
  }

  async function test() {
    setTesting(true);
    try {
      const res = await aiApi.chat([{ role: 'user', content: '用一句话介绍你自己，并说明能帮师生做什么。' }]);
      message.success(`连接成功 · ${res.model}：${res.content.slice(0, 60)}`);
    } catch (e) {
      message.error(e instanceof Error ? e.message : '测试失败');
    } finally {
      setTesting(false);
    }
  }

  /** 从模型厂商的 /models 接口拉取真实可用模型，密钥只发到本服务器、由服务端代为请求 */
  async function fetchModels() {
    const v = form.getFieldsValue();
    const baseUrl = (v.base_url || '').trim();
    // 先在前端把明显的缺项拦下来并说清楚，否则用户只会看到一句笼统的失败
    if (!baseUrl) {
      message.warning('请先填写 API 地址，再拉取模型');
      return;
    }
    if (!(v.api_key || '').trim() && !saved?.has_api_key) {
      message.warning('请先填写 API KEY（或先保存已有密钥），再拉取模型');
      return;
    }
    setFetching(true);
    try {
      const res = await aiApi.models({
        base_url: baseUrl,
        api_key: v.api_key || undefined,
        provider: v.provider || provider,
      });
      setDynamicModels(res.models);
      // 拉到的模型若正好只有一个，直接填上，省得管理员再去下拉里点一次
      if (res.models.length === 1) form.setFieldValue('model', res.models[0]);
      message.success(`已从厂商获取 ${res.models.length} 个模型，可在「模型」下拉中选择`);
    } catch (e) {
      // 服务端返回的是 4xx 业务提示（如「请先填写 API KEY」），直接透出中文原因
      message.error(e instanceof Error ? e.message : '拉取模型失败，请检查 API 地址与密钥');
    } finally {
      setFetching(false);
    }
  }

  if (loading) return <div className="stack"><Spin tip="加载配置…" /></div>;

  return (
    <div className="stack">
      <h1 className="page-title">AI 助手设置</h1>
      <p className="meta">
        在首页显示「问助手」入口。选好提供商与模型后，唯一需要去厂商控制台获取的是 API KEY；
        API 地址由预设自动填入，也可点「从模型厂商拉取」直接获取该厂商的可用模型。
      </p>
      <Alert
        type="info"
        showIcon
        message="密钥安全与使用门槛"
        description="API KEY 以密文存于服务器数据库，后台只显示尾号，前端与小程序永远拿不到明文；对话请求由服务端代理发出。助手仅对已登录师生开放，未登录访客可看到入口但无法提问（服务端强制鉴权）。"
      />
      <Form form={form} layout="vertical" style={{ maxWidth: 720 }} initialValues={{ enabled: false }}>
        <Form.Item name="provider" label="模型提供商" rules={[{ required: true }]}>
          <Select onChange={onProviderChange} options={providers.map((p) => ({ value: p.id, label: p.name }))} />
        </Form.Item>
        {current?.key_url ? (
          <p className="meta" style={{ marginTop: -16 }}>
            获取 API KEY：
            <a href={current.key_url} target="_blank" rel="noreferrer noopener">{current.key_url}</a>
            {current.note ? ` · ${current.note}` : ''}
          </p>
        ) : null}

        <Form.Item name="base_url" label="API 地址" rules={[{ required: true, message: '请填写 API 地址' }]}>
          <Input placeholder="选择提供商后自动填入，可手动修改" />
        </Form.Item>

        <Form.Item
          name="model"
          label="模型"
          rules={[{ required: true, message: '请选择或填写模型名' }]}
          extra={
            <div className="stack" style={{ gap: 6, marginTop: 6 }}>
              {current?.id === 'custom' ? (
                <span className="meta">
                  自定义厂商没有预设模型名：下拉里几个常见模型名只是参考，请以「从模型厂商拉取」的结果为准；也可以直接输入厂商的模型名。
                </span>
              ) : null}
              <div>
                <Button size="small" loading={fetching} onClick={() => void fetchModels()} style={{ marginTop: 6 }}>
                  从模型厂商拉取可用模型
                </Button>
              </div>
            </div>
          }
        >
          <AutoComplete
            options={modelOptions}
            placeholder="从预设或厂商列表中选择，也可直接输入模型名"
            filterOption={(input, option) => String(option?.value ?? '').toLowerCase().includes(input.toLowerCase())}
            onSearch={(v) => setModelSearch(v)}
            // 必须显式给 notFoundContent：antd 在 combobox 模式下默认把它置空，
            // rc-select 见候选为空就会把 open 强制按回 false（下拉点了没反应）。
            // 给一个真值节点后，空候选时也能展开并看到提示。
            notFoundContent={
              <span className="meta">
                {modelSearch.trim()
                  ? `没有匹配的候选模型，直接回车即可使用「${modelSearch.trim()}」`
                  : '暂无候选模型：请填写 API 地址与 KEY 后点下方「从模型厂商拉取可用模型」；也可直接输入模型名回车。'}
              </span>
            }
          />
        </Form.Item>

        <Form.Item
          name="api_key"
          label="API KEY"
          extra={saved?.has_api_key ? `已保存 ${saved.api_key_hint}；留空表示不更换` : '尚未配置，启用前必须填写'}
        >
          <Input.Password autoComplete="new-password" placeholder={saved?.has_api_key ? '留空保持不变' : '粘贴从厂商控制台获取的 KEY'} />
        </Form.Item>

        <Form.Item name="welcome" label="首页欢迎语">
          <Input placeholder="你好，我是科创助手。关于实验室预约、开放课和成果展示，都可以问我。" />
        </Form.Item>

        <Form.Item
          name="quick_asks"
          label="首页预设问题"
          extra="输入一条后按回车添加，最多 8 条；网页端与小程序端共用。留空则使用系统默认三条。"
        >
          <Select mode="tags" placeholder="例如：如何预约实验室？" tokenSeparators={[',']} />
        </Form.Item>

        <Form.Item name="system_prompt" label="系统提示词（约束助手回答范围）">
          <Input.TextArea rows={4} />
        </Form.Item>

        <Form.Item name="enabled" label="启用助手" valuePropName="checked">
          <Switch />
        </Form.Item>

        <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
          <Button type="primary" className="touch" loading={saving} onClick={() => void save()}>
            保存配置
          </Button>
          <Button className="touch" loading={testing} disabled={!saved?.enabled} onClick={() => void test()}>
            发送测试问题
          </Button>
          <Button className="touch" danger disabled={!saved?.has_api_key} onClick={() => void clearKey()}>
            清除密钥
          </Button>
          <span className="meta">保存并启用后，已登录师生可在首页与小程序端使用助手；未登录访客需先登录。</span>
        </div>
      </Form>
    </div>
  );
}
