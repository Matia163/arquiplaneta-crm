export const dynamic = "force-dynamic";

export default function SetupPage() {
  const ok = !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return (
    <main className="mx-auto max-w-2xl px-6 py-16 text-slate-700">
      <div className="text-xs font-semibold tracking-[0.2em] text-slate-500">ARQUIPLANETA · CRM</div>
      <h1 className="mt-1 text-2xl font-semibold text-navy-900">Falta conectar Supabase</h1>
      {ok ? (
        <p className="mt-4">Las claves ya están cargadas. <a className="text-upcoming underline" href="/login">Ir al login</a></p>
      ) : (
        <ol className="mt-6 list-decimal space-y-3 pl-5 text-sm leading-relaxed">
          <li>Creá un proyecto en <b>supabase.com</b> y copiá URL, <i>anon key</i> y <i>service_role key</i> desde Project Settings → API.</li>
          <li>
            En la carpeta <code className="rounded bg-slate-100 px-1">crm</code>, copiá <code className="rounded bg-slate-100 px-1">.env.example</code> como{" "}
            <code className="rounded bg-slate-100 px-1">.env.local</code> y completá los 3 valores.
          </li>
          <li>Ejecutá en el SQL Editor de Supabase los 3 archivos de <code className="rounded bg-slate-100 px-1">supabase/migrations/</code>, en orden.</li>
          <li>
            Detené el servidor (<b>Ctrl+C</b>) y volvé a correr <code className="rounded bg-slate-100 px-1">npm run dev</code>: Next.js lee{" "}
            <code className="rounded bg-slate-100 px-1">.env.local</code> solo al arrancar.
          </li>
        </ol>
      )}
    </main>
  );
}
