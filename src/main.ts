/**
 * 入口：挂载应用并暴露一个只读调试句柄（E2E 测试用来读取界面状态）。
 */
import './ui/styles.css';
import { App } from './ui/app';

const root = document.getElementById('app');
if (root) {
  const app = new App(root);
  app.start();
  (window as unknown as { __zwdzjs?: { app: App } }).__zwdzjs = { app };
} else {
  document.body.textContent = '页面缺少 #app 容器，无法启动游戏。';
}
