import { defineConfig, loadEnv, type Plugin, type ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { fetchDashboard, resolveConfig } from './shared/feishu.mjs';

/** 本地开发时模拟线上 /api/data，保证刷新即可看到飞书最新数据 */
function feishuApi(env: Record<string, string>): Plugin {
  return {
    name: 'feishu-api-dev',
    configureServer(server: ViteDevServer) {
      server.middlewares.use('/api/data', (_req, res) => {
        void (async () => {
          try {
            const data = await fetchDashboard(
              resolveConfig({
                spreadsheetToken: env.FEISHU_SPREADSHEET_TOKEN,
                wikiToken: env.FEISHU_WIKI_TOKEN,
                sheetIds: env.FEISHU_SHEET_IDS,
                units: env.FEISHU_UNITS ? JSON.parse(env.FEISHU_UNITS) : undefined,
              }),
              env,
            );
            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-store');
            res.end(JSON.stringify(data));
          } catch (error) {
            res.statusCode = 502;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
          }
        })();
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), feishuApi(env)],
    build: {
      target: 'es2020',
    },
  };
});
