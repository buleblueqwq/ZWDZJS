import { defineConfig, type Plugin } from 'vite';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/**
 * 生成 404.html 作为 GitHub Pages 的兜底页。
 * 游戏使用 hash 路由（#/adventure 等），即使误访问未知路径也会回到可运行入口。
 * 由于构建使用相对 base（./assets/...），深层路径（如 /ZWDZJS/a/b）直接渲染 404.html 会让相对资源 404，
 * 因此 404.html 内嵌一段脚本：按当前路径的第一段推导站点根（/仓库名/ 或 /），再跳到根路径的 hash 入口。
 * 不硬编码任何仓库名，也不硬编码 /assets/。
 */
const FALLBACK_REDIRECT = `    <script>
      (function () {
        var seg = location.pathname.split('/').filter(Boolean);
        // 项目站点（/仓库名/深层路径）→ 回到 /仓库名/；用户站点根路径（/xxx）→ 回到 /
        var base = seg.length >= 2 ? '/' + seg[0] + '/' : '/';
        location.replace(base + '#/');
      })();
    </script>
`;

function fallback404(): Plugin {
  return {
    name: 'zwdzjs-404-fallback',
    apply: 'build',
    closeBundle() {
      const index = resolve(rootDir, 'dist/index.html');
      const fallback = resolve(rootDir, 'dist/404.html');
      if (!existsSync(index)) return;
      const html = readFileSync(index, 'utf8');
      writeFileSync(fallback, html.replace('</head>', `${FALLBACK_REDIRECT}</head>`));
    },
  };
}

export default defineConfig({
  // 相对 base：仓库站点 /ZWDZJS/ 与用户站点根路径都能正确加载，绝不硬编码 /assets/...
  base: './',
  plugins: [fallback404()],
  server: { host: '0.0.0.0', port: 5173 },
  preview: { host: '0.0.0.0', port: 4173 },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2020',
    sourcemap: false,
    assetsInlineLimit: 4096,
    chunkSizeWarningLimit: 900,
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120000,
    hookTimeout: 120000,
  },
} as any);
