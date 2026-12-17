import { mcpGet, mcpOptions, mcpPost } from "@/lib/mcp/route-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Enlace personal: https://<sitio>/api/mcp/apl_xxxxx (funciona en ChatGPT y Claude Code)
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  return mcpPost(req, (await params).token);
}
export const GET = mcpGet;
export const DELETE = mcpGet;
export const OPTIONS = mcpOptions;
