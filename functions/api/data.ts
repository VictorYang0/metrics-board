import { fetchDashboard, resolveConfig } from '../../shared/feishu.mjs';

type Env = Record<string, string | undefined>;

export async function onRequestGet({ env }: { env: Env }): Promise<Response> {
  try {
    const data = await fetchDashboard(
      resolveConfig({
        spreadsheetToken: env.FEISHU_SPREADSHEET_TOKEN,
        wikiToken: env.FEISHU_WIKI_TOKEN,
        sheetIds: env.FEISHU_SHEET_IDS,
        units: parseUnits(env.FEISHU_UNITS),
      }),
      env,
    );
    return json(data, 200);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : String(error) }, 502);
  }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

function parseUnits(value?: string): Record<string, string> | undefined {
  if (!value) return undefined;
  try {
    return JSON.parse(value) as Record<string, string>;
  } catch {
    return undefined;
  }
}
