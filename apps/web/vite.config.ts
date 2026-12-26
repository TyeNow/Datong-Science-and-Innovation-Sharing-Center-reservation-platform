import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@docs': path.resolve(__dirname, '../../docs'),
    },
  },
  server: {
    port: 5173,
    fs: { allow: [path.resolve(__dirname, '../..')] },
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:3000',
        changeOrigin: true,
      },
    },
  },
  preview: { port: 4173 },
  build: {
    // 线上不公开 sourcemap（源码全量暴露），本地开发仍可用浏览器调试。
    sourcemap: process.env.NODE_ENV !== 'production',
    outDir: 'dist',
    // antd 全量 ESM 约 1.1MB（gzip 366kB），按需加载改造成本远大于收益，
    // 这里按已知可接受的体积设阈值，避免每次构建刷无意义的告警。
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        // 以前全部打进 1.68MB 的单 chunk，首屏要等整个 antd + 编辑器下完。
        // 按依赖边界拆分后可并行下载、长缓存命中率也更高。
        // 注意：不能再给「其余所有 node_modules」兜底塞进一个 vendor——
        // react-dom 依赖 scheduler、react-router 依赖 @remix-run/router，
        // 一旦它们被分到不同 chunk 就会形成 vendor -> react -> vendor 循环。
        // react 生态整体归一块，其余小依赖交给 Rollup 自动切分。
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/@tiptap|prosemirror/.test(id)) return 'editor';
          if (/node_modules\/(antd|@ant-design|rc-)\//.test(id)) return 'antd';
          if (/node_modules\/(react|react-dom|scheduler|react-router|react-router-dom|@remix-run)\//.test(id)) return 'react';
          if (/node_modules\/dayjs\//.test(id)) return 'dayjs';
          return undefined;
        },
      },
    },
  },
});
