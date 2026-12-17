import { mcpGet, mcpOptions, mcpPost } from "@/lib/mcp/route-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Alternativa con encabezado: Authorization: Bearer apl_xxxxx
export async function POST(req: Request) {
  return mcpPost(req);
}
export const GET = mcpGet;
export const DELETE = mcpGet;
export const OPTIONS = mcpOptions;
