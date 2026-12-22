// Eventos del Google Calendar del usuario con sesión, para mostrarlos en el Calendario del CRM.
// La dirección secreta iCal se guarda en los metadatos de SU usuario (no la ve nadie más).
import { eventsFromIcs, fetchGoogleIcs, normalizeGoogleIcalUrl } from "@/lib/google-ical";
import { supabaseServer } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

export async function GET(req: Request) {
  const sb = await supabaseServer();
  const { data } = await sb.auth.getUser();
  if (!data.user) return json({ error: "Sin sesión" }, 401);

  const p = new URL(req.url).searchParams;
  const from = p.get("from") ?? "";
  const to = p.get("to") ?? "";
  if (!ISO.test(from) || !ISO.test(to) || from > to) return json({ error: "Rango inválido" }, 400);
  if ((Date.parse(to) - Date.parse(from)) / 86400000 > 62) return json({ error: "Rango demasiado largo" }, 400);

  const url = normalizeGoogleIcalUrl(data.user.user_metadata?.google_ical_url as string | undefined);
  if (!url) return json({ connected: false, events: [] });
  try {
    const events = eventsFromIcs(await fetchGoogleIcs(url), from, to);
    return json({ connected: true, events });
  } catch (e) {
    return json({ connected: true, events: [], error: e instanceof Error ? e.message : "No se pudo leer Google Calendar." });
  }
}
