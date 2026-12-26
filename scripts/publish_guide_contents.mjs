#!/usr/bin/env node
/**
 * V2.3 · 把内置教程文案录入后台并发布
 *
 * 背景：教程文案的后台（编辑 / 草稿 / 发布 / 回退）功能在 V2.2 已经做完并验证过，
 * 但生产库里一条正式文案都没有——前台一直靠「读不到已发布内容就回退内置文案」兜底。
 * 这等于交付了一个空编辑器。
 *
 * 这个脚本做的事：
 *   1. 从前端真源 apps/web/src/pages/v2/guide.ts 取出 PANEL_GUIDES 与 ROLE_GUIDES；
 *   2. 逐条走真实接口 PUT /guide-contents（保存落草稿）；
 *   3. 再逐条 POST /guide-contents/:id/publish（发布后才对师生生效）。
 *
 * 不直写数据库：走接口才能顺带验证「保存 → 发布」这条链路本身是通的。
 *
 * 用法：node scripts/publish_guide_contents.mjs [--base https://dt.ty2c.com] [--dry-run]
 */
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '..');
const GUIDE_TS = join(REPO, 'apps', 'web', 'src', 'pages', 'v2', 'guide.ts');

const args = process.argv.slice(2);
const BASE = getArg('--base') ?? 'https://dt.ty2c.com';
const DRY = args.includes('--dry-run');
const ADMIN_USER = process.env.KC_ADMIN_USER ?? 'admin';
const ADMIN_PASS = process.env.KC_ADMIN_PASS;

function getArg(flag) {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
}

if (!ADMIN_PASS && !DRY) {
  console.error('缺少管理员密码：请设置环境变量 KC_ADMIN_PASS，或加 --dry-run 只看内容不提交');
  process.exit(2);
}

/** 把 guide.ts 打成临时 ESM 模块再动态导入——不引额外的 TS 运行时。 */
async function loadGuides() {
  const outfile = join(REPO, '.tmp-guide-export.mjs');
  await build({
    entryPoints: [GUIDE_TS],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    logLevel: 'error',
  });
  const mod = await import(`file://${outfile}?t=${Date.now()}`);
  return { PANEL_GUIDES: mod.PANEL_GUIDES, ROLE_GUIDES: mod.ROLE_GUIDES };
}

async function api(method, path, { token, body } = {}) {
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let payload = {};
  try {
    payload = text ? JSON.parse(text) : {};
  } catch {
    payload = { raw: text };
  }
  return { status: res.status, payload };
}

async function login() {
  const { status, payload } = await api('POST', '/api/v1/auth/login', {
    body: { principal: ADMIN_USER, password: ADMIN_PASS },
  });
  if (status !== 200 && status !== 201) {
    throw new Error(`登录失败 HTTP ${status}：${JSON.stringify(payload).slice(0, 200)}`);
  }
  const token = payload?.data?.access_token;
  if (!token) throw new Error('登录响应里没有 token');
  return token;
}

async function main() {
  const { PANEL_GUIDES, ROLE_GUIDES } = await loadGuides();
  const panelKeys = Object.keys(PANEL_GUIDES);
  const roleKeys = Object.keys(ROLE_GUIDES);

  console.log(`面板文案 ${panelKeys.length} 条，角色文案 ${roleKeys.length} 条`);

  if (DRY) {
    for (const k of panelKeys) {
      const g = PANEL_GUIDES[k];
      console.log(`\n[面板] ${k} · ${g.title}（${g.level}）`);
      console.log(`  what: ${g.what}`);
      console.log(`  how : ${g.how.join(' / ')}`);
      console.log(`  tip : ${g.tip}`);
    }
    for (const k of roleKeys) {
      const g = ROLE_GUIDES[k];
      console.log(`\n[角色] ${k} · ${g.eyebrow}`);
      console.log(`  intro: ${g.intro}`);
      console.log(`  步骤  : ${g.firstSteps.map((s) => s.title).join(' / ')}`);
      console.log(`  FAQ   : ${g.faq.length} 条`);
    }
    return;
  }

  const token = await login();

  // 1) 面板文案：scope=panel，key=面板 key，role=all
  let saved = 0;
  let published = 0;
  const failures = [];

  for (const key of panelKeys) {
    const g = PANEL_GUIDES[key];
    const content = {
      tab: g.tab,
      title: g.title,
      what: g.what,
      how: g.how,
      tip: g.tip,
      level: g.level,
    };
    const { status, payload } = await api('PUT', '/api/v1/guide-contents', {
      token,
      body: { scope: 'panel', key, role: 'all', content },
    });
    if (status !== 200 && status !== 201) {
      failures.push(`面板 ${key}：保存失败 HTTP ${status} ${JSON.stringify(payload).slice(0, 120)}`);
      continue;
    }
    saved += 1;
    const id = payload?.data?.id;
    if (!id) {
      failures.push(`面板 ${key}：保存成功但没返回 id`);
      continue;
    }
    const pub = await api('POST', `/api/v1/guide-contents/${id}/publish`, { token });
    if (pub.status === 200 || pub.status === 201) published += 1;
    else failures.push(`面板 ${key}：发布失败 HTTP ${pub.status}`);
  }

  // 2) 角色文案：scope=role，key=角色名
  for (const key of roleKeys) {
    const g = ROLE_GUIDES[key];
    const content = {
      eyebrow: g.eyebrow,
      intro: g.intro,
      scope: g.scope,
      firstSteps: g.firstSteps,
      faq: g.faq,
    };
    const { status, payload } = await api('PUT', '/api/v1/guide-contents', {
      token,
      body: { scope: 'role', key, role: 'all', content },
    });
    if (status !== 200 && status !== 201) {
      failures.push(`角色 ${key}：保存失败 HTTP ${status} ${JSON.stringify(payload).slice(0, 120)}`);
      continue;
    }
    saved += 1;
    const id = payload?.data?.id;
    if (!id) {
      failures.push(`角色 ${key}：保存成功但没返回 id`);
      continue;
    }
    const pub = await api('POST', `/api/v1/guide-contents/${id}/publish`, { token });
    if (pub.status === 200 || pub.status === 201) published += 1;
    else failures.push(`角色 ${key}：发布失败 HTTP ${pub.status}`);
  }

  console.log(`\n保存 ${saved} 条，发布 ${published} 条`);
  if (failures.length) {
    console.error('\n失败明细：');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('全部完成');
}

main().catch((err) => {
  console.error('执行失败：', err?.message ?? err);
  process.exit(1);
});
