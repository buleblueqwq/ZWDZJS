import { defineConfig, type Plugin } from 'vite';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/**
 * 生成 404.html 作为 GitHub Pages 的兜底页。
 * 游戏使用 hash 路由（#/adventure 等），即使误访问未知路径也会回到可运行入口。
 * 构建使用相对 base（./assets/...），深层路径（如 /ZWDZJS/a/b）若直接渲染 index.html 会让相对资源解析到
 * /ZWDZJS/a/b/assets/... 而 404，因此 404.html 是一个不引用任何外部资源的极简页面：
 * 内嵌脚本按当前路径的第一段推导站点根（/仓库名/ 或 /），再跳到根路径的 hash 入口。
 * 不硬编码任何仓库名，也不硬编码 /assets/。
 * 若在用户站点根路径下访问多段未知路径被误判为项目路径，下一跳会自愈回 /#/。
 */
const FALLBACK_404 = `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="robots" content="noindex" />
    <meta name="theme-color" content="#1f3a2b" />
    <title>正在返回 · 庭院守卫战</title>
    <style>
      html,body{height:100%;margin:0;background:#1f3a2b;color:#f3ead2;font-family:system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}
      main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center}
      h1{margin:0;font-size:22px;font-weight:700}
      p{margin:0;font-size:14px;opacity:.85}
      a{color:#f6c62f}
    </style>
    <script>
      (function () {
        var seg = location.pathname.split('/').filter(Boolean);
        // 项目站点（/仓库名/深层路径）→ 回到 /仓库名/；用户站点根路径（/xxx）→ 回到 /
        var base = seg.length >= 2 ? '/' + seg[0] + '/' : '/';
        location.replace(base + '#/');
      })();
    </script>
  </head>
  <body>
    <main>
      <h1>页面走丢了</h1>
      <p>正在返回游戏主菜单… 如果没有自动跳转，<a id="home" href="/">点这里</a>。</p>
    </main>
    <script>
      (function () {
        var seg = location.pathname.split('/').filter(Boolean);
        var a = document.getElementById('home');
        if (a) a.href = (seg.length >= 2 ? '/' + seg[0] + '/' : '/') + '#/';
      })();
    </script>
  </body>
</html>
`;

function fallback404(): Plugin {
  return {
    name: 'zwdzjs-404-fallback',
    apply: 'build',
    closeBundle() {
      const dist = resolve(rootDir, 'dist');
      if (!existsSync(resolve(dist, 'index.html'))) return;
      writeFileSync(resolve(dist, '404.html'), FALLBACK_404);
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
