/**
 * V2.7.3 · API Docker 构建上下文
 *
 * 构建命令从仓库根目录执行：docker build -f apps/api/Dockerfile .
 * 因此 /app 下是全仓，Prisma schema 在 /app/apps/api/prisma/schema.prisma。
 * 若仍在 /app 下执行 prisma generate，会报 “Could not find Prisma Schema”。
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const dockerfile = readFileSync(
  join(__dirname, '..', '..', 'Dockerfile'),
  'utf8',
);

describe('V2.7.3 · API Docker 构建上下文', () => {
  it('依赖安装在仓库根目录，生成与编译在 apps/api 工作目录', () => {
    const rootWorkdir = dockerfile.indexOf('WORKDIR /app\n');
    const install = dockerfile.indexOf('RUN npm install\n');
    const copyAll = dockerfile.indexOf('COPY . .\n');
    const apiWorkdir = dockerfile.indexOf('WORKDIR /app/apps/api\n');
    const generate = dockerfile.indexOf('/app/node_modules/.bin/prisma generate');

    expect(rootWorkdir).toBeGreaterThanOrEqual(0);
    expect(install).toBeGreaterThan(rootWorkdir);
    expect(copyAll).toBeGreaterThan(install);
    expect(apiWorkdir).toBeGreaterThan(copyAll);
    expect(generate).toBeGreaterThan(apiWorkdir);
  });

  it('安装依赖前复制工作区清单，否则 npm 不会安装 API 的本地 CLI', () => {
    const apiManifest = dockerfile.indexOf('COPY apps/api/package.json ./apps/api/package.json');
    const webManifest = dockerfile.indexOf('COPY apps/web/package.json ./apps/web/package.json');
    const install = dockerfile.indexOf('RUN npm install\n');

    expect(apiManifest).toBeGreaterThanOrEqual(0);
    expect(webManifest).toBeGreaterThanOrEqual(0);
    expect(install).toBeGreaterThan(apiManifest);
    expect(install).toBeGreaterThan(webManifest);
  });

  it('调用工作区本地 CLI，避免 npx 另装一份导致配置依赖解析失败', () => {
    expect(dockerfile).toContain('/app/node_modules/.bin/prisma generate');
    expect(dockerfile).toContain('/app/node_modules/.bin/nest build');
    expect(dockerfile).toContain('/app/node_modules/.bin/prisma migrate deploy');
    expect(dockerfile).not.toContain('npx prisma@7.10.0 generate');
    expect(dockerfile).not.toContain('npx nest build');
    expect(dockerfile).not.toContain('npx prisma@7.10.0 migrate deploy');
  });

  it('运行镜像安装依赖前也复制工作区清单，保证 @nestjs/core 等业务依赖进镜像', () => {
    const runtimeStart = dockerfile.indexOf('FROM node:24.22-bookworm-slim AS runtime');
    const runtime = dockerfile.slice(runtimeStart);
    const apiManifest = runtime.indexOf('COPY apps/api/package.json ./apps/api/package.json');
    const webManifest = runtime.indexOf('COPY apps/web/package.json ./apps/web/package.json');
    const install = runtime.indexOf('RUN npm install --omit=dev');

    expect(apiManifest).toBeGreaterThanOrEqual(0);
    expect(webManifest).toBeGreaterThanOrEqual(0);
    expect(install).toBeGreaterThan(apiManifest);
    expect(install).toBeGreaterThan(webManifest);
  });

  it('运行镜像从 apps/api 复制编译产物、Prisma schema 和配置', () => {
    expect(dockerfile).toContain('COPY --from=build /app/apps/api/dist ./dist');
    expect(dockerfile).toContain('COPY --from=build /app/apps/api/prisma ./prisma');
    expect(dockerfile).toContain(
      'COPY --from=build /app/apps/api/prisma.config.ts ./prisma.config.ts',
    );
  });
});
