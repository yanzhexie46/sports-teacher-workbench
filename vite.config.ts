import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
// 本机搜索/抓正文代理（见 proxy/server.mjs），让「联网参考」不依赖 Cloudflare Worker
import { handleApi } from './proxy/server.mjs';

/** 把 /api/search、/api/page 挂到 dev server 上 */
function localSearchProxy(): Plugin {
  return {
    name: 'local-search-proxy',
    configureServer(server: ViteDevServer) {
      server.middlewares.use((req, res, next) => {
        void handleApi(req, res).then((handled) => {
          if (!handled) next();
        });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const demo = mode === 'github-pages' || loadEnv(mode, '.', 'GITHUB_PAGES').GITHUB_PAGES === 'true';
  return {
  base: demo ? '/sports-teacher-workbench/' : '/',
  define: { 'import.meta.env.VITE_DEMO': JSON.stringify(demo ? 'true' : 'false') },
  plugins: [react(), localSearchProxy()],
  server: {
    port: 5173,
    watch: {
      // 编辑工具会先写临时目录再改名，Windows 上监听这些临时文件会 EBUSY 把 dev server 打挂
      ignored: ['**/.*.tmpdir/**', '**/*.tmp', '**/docs/**', '**/*.md'],
    },
  },
  };
});

