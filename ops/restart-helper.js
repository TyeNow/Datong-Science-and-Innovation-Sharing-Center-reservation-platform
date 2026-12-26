/**
 * V2.6.4 · 重启请求的读写助手（跑在 kechuang-api 容器内）。
 *
 * 用法：
 *   docker exec -i kechuang-api node - read            < ops/restart-helper.js
 *   docker exec -i kechuang-api node - mark <nonce>     < ops/restart-helper.js
 *
 * 两个容易踩的坑，都写在下面免得下次再踩：
 *
 * 1. 为什么是 `node -` 而不是 `node`：
 *    `node < file.js read` 里，node 会把 `read` 当成脚本路径，
 *    结果是 "Cannot find module '/app/read'"。
 *    `node -` 明确表示「从 stdin 读脚本」，后面的参数才会进 process.argv。
 *
 * 2. 为什么必须给 PrismaClient 装 adapter：
 *    Prisma 7 不再有内置的原生引擎，必须传 driver adapter 才能连库。
 *    这里跟 API 里的 PrismaService 用同一套 PrismaPg + DATABASE_URL。
 *
 * 为什么用文件而不是 node -e：
 *    node -e 的代码要穿过两层 shell（宿主 sh → docker exec → node），
 *    里面的引号与 $ 都要转义，极易出错。
 *    改成从 stdin 喂源码，宿主侧只做一次重定向，脚本本体不用任何转义。
 */
const { PrismaPg } = require('@prisma/adapter-pg');
const { PrismaClient } = require('/app/dist/generated/prisma');

const KEY = 'restart_request';

async function main() {
  const [mode, nonce] = process.argv.slice(2);
  if (!mode) {
    process.stderr.write('用法: node - read|mark [nonce]（脚本从 stdin 读）\n');
    process.exitCode = 2;
    return;
  }
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    process.stderr.write('DATABASE_URL 未设置\n');
    process.exitCode = 1;
    return;
  }
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  try {
    if (mode === 'read') {
      const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
      if (!row) return;
      process.stdout.write(JSON.stringify(row.value || {}));
      return;
    }
    if (mode === 'mark') {
      const row = await prisma.systemSetting.findUnique({ where: { key: KEY } });
      if (!row) return;
      const value = { ...(row.value || {}), handled_at: new Date().toISOString() };
      if (nonce && value.nonce !== nonce) {
        // 请求已经被新的请求覆盖了，别把新请求标成已处理
        return;
      }
      await prisma.systemSetting.update({ where: { key: KEY }, data: { value } });
      return;
    }
    process.stderr.write('用法: node - read|mark [nonce]\n');
    process.exitCode = 2;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  process.stderr.write(String(err && err.message ? err.message : err) + '\n');
  process.exitCode = 1;
});
