import type { NextRequest } from "next/server";
import { guard } from "@/lib/auth";
import { callAgent } from "@/lib/agent";

// Dashboard-only bridge to the acquisition agent: the session is checked here,
// then the call goes out with the server-held AGENT_API_KEY.
type Params = { params: Promise<{ path: string[] }> };

async function forward(req: NextRequest, { params }: Params, withBody: boolean) {
  const no = guard(req); if (no) return no;
  const { path } = await params;
  let body: unknown;
  if (withBody) {
    const text = await req.text();
    if (text.length > 100_000) return Response.json({ error: "Request is too large." }, { status: 413 });
    try { body = text ? JSON.parse(text) : {}; } catch { return Response.json({ error: "Request body is not valid JSON." }, { status: 400 }); }
  }
  const result = await callAgent(req.method, path.join("/"), req.nextUrl.search, body);
  return Response.json(result.body, { status: result.status });
}

export const GET = (req: NextRequest, ctx: Params) => forward(req, ctx, false);
export const POST = (req: NextRequest, ctx: Params) => forward(req, ctx, true);
export const PATCH = (req: NextRequest, ctx: Params) => forward(req, ctx, true);
