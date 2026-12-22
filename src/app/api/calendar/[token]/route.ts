// Feed iCalendar de reuniones para suscribirse desde Google Calendar (o Outlook / Apple).
// URL: https://<sitio>/api/calendar/cal_xxxxx.ics · solo lectura · el token se guarda hasheado.
import { addDaysISO, todayISO } from "@/lib/domain/dates";
import { STAGE_BY_KEY, type StageKey } from "@/lib/domain/catalog";
import { buildIcs, type MeetingEvent } from "@/lib/calendar";
import { hashToken, serviceClient } from "@/lib/mcp/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => new Response("Calendario no encontrado o revocado.", { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const token = (await params).token.replace(/\.ics$/i, "");
  if (!/^cal_[A-Za-z0-9_-]{30,}$/.test(token)) return notFound();

  const sb = serviceClient();
  const feed = await sb
    .from("calendar_feeds")
    .select("id, scope, member:team_members(id, name, active)")
    .eq("token_hash", hashToken(token))
    .is("revoked_at", null)
    .maybeSingle();
  const member = feed.data?.member as unknown as { id: string; name: string; active: boolean } | null;
  if (feed.error || !feed.data || !member?.active) return notFound();

  // Reuniones desde 3 meses atrás hasta 1 año adelante.
  const today = todayISO();
  let q = sb
    .from("contacts")
    .select("id, full_name, company, meeting_date, meeting_time, stage_key, next_action, linkedin_url, contact_info, owner:team_members!contacts_owner_id_fkey(name)")
    .not("meeting_date", "is", null)
    .gte("meeting_date", addDaysISO(today, -92))
    .lte("meeting_date", addDaysISO(today, 366))
    .order("meeting_date")
    .limit(5000);
  if (feed.data.scope === "mine") q = q.eq("owner_id", member.id);
  const r = await q;
  if (r.error) return new Response("Error al leer las reuniones.", { status: 500 });

  const origin = new URL(req.url).origin;
  const events: MeetingEvent[] = r.data.map((c) => ({
    id: c.id,
    full_name: c.full_name,
    company: c.company,
    meeting_date: c.meeting_date,
    meeting_time: c.meeting_time,
    owner_name: (c.owner as unknown as { name: string } | null)?.name ?? null,
    stage_label: STAGE_BY_KEY[c.stage_key as StageKey]?.label ?? null,
    next_action: c.next_action,
    linkedin_url: c.linkedin_url,
    contact_info: c.contact_info,
  }));
  await sb.from("calendar_feeds").update({ last_used_at: new Date().toISOString() }).eq("id", feed.data.id);

  const name = feed.data.scope === "team" ? "CRM ARQUIPLANETA · Reuniones del equipo" : `CRM ARQUIPLANETA · Reuniones de ${member.name}`;
  const ics = buildIcs(events, { name, host: new URL(req.url).host, crmUrl: (id) => `${origin}/calendario?contacto=${id}` });
  return new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": 'inline; filename="reuniones.ics"',
      "cache-control": "no-store",
    },
  });
}
