import { NextResponse } from "next/server";
import { handleRpc, resolveToken } from "./server";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS, DELETE",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, Mcp-Session-Id, Mcp-Protocol-Version",
};

function tokenFrom(req: Request, pathToken?: string) {
  if (pathToken) return pathToken;
  const auth = req.headers.get("authorization");
  return auth?.toLowerCase().startsWith("bearer ") ? auth.slice(7).trim() : null;
}

export async function mcpPost(req: Request, pathToken?: string) {
  const member = await resolveToken(tokenFrom(req, pathToken));
  if (!member) {
    return NextResponse.json(
      { jsonrpc: "2.0", id: null, error: { code: -32001, message: "Enlace del conector inválido o revocado. Generá uno nuevo en Mi cuenta." } },
      { status: 401, headers: CORS },
    );
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400, headers: CORS });
  }
  const result = await handleRpc(body, member);
  if (result === null) return new Response(null, { status: 202, headers: CORS });
  return NextResponse.json(result, { headers: CORS });
}

// Sin estado: no hay stream SSE del servidor ni sesiones que cerrar.
export const mcpGet = () => new Response("Method Not Allowed", { status: 405, headers: { ...CORS, Allow: "POST" } });
export const mcpOptions = () => new Response(null, { status: 204, headers: CORS });
