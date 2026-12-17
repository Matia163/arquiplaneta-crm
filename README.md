# ARQUIPLANETA · CRM Comercial

Next.js 15 + Supabase (Postgres, Auth, Realtime). Reemplaza `ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx`.

## Puesta en marcha (una vez)

1. **Crear proyecto** en [supabase.com](https://supabase.com) (región São Paulo). Copiar `.env.example` → `.env.local` y completar URL, anon key y service role key (Project Settings → API).
2. **Aplicar migraciones**: abrir *SQL Editor* y ejecutar en orden los 3 archivos de `supabase/migrations/`
   (o `npx supabase link --project-ref <ref>` + `npx supabase db push`).
3. **Emails del equipo**: en *Table Editor → team_members* cargar el email de Florencia, Matías y Rocío.
4. **Usuarios**: *Authentication → Users → Invite user* con esos mismos emails. En *Authentication → Providers → Email* desactivar "Allow new users to sign up" (solo entra quien fue invitado). En *URL Configuration* agregar `http://localhost:3000/auth/callback` y la URL de producción.
5. **Importar el Excel**:
   ```bash
   npm run import:xlsx -- "../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx"          # vista previa
   npm run import:xlsx -- "../ARQUIPLANETA_CRM_CEO_v2_Mejorado.xlsx" --apply  # importa
   ```
   Después, las re-importaciones se pueden hacer desde la app (*Importar Excel*, solo admin/CEO).
6. `npm run dev` → http://localhost:3000. Deploy: Vercel con las dos variables `NEXT_PUBLIC_*` (la service role **no** va a Vercel).

## Reglas de negocio

| Regla | Dónde |
|---|---|
| Normalización de etapa/segmento/país (port 1:1 de las columnas [Auto] del Excel) | `src/lib/domain/normalize.ts` |
| Estado de agenda, verificación de invitaciones, urgencia | `src/lib/domain/agenda.ts` + vista `v_contacts` |
| KPIs del tablero (tasa = respuestas 3–7 / activos sin etapa 9) | `src/lib/domain/kpis.ts` + vista `v_kpis` |
| Permisos: todos leen; vendedores editan sus contactos; admin/CEO todo | `20261217000003_rls_seed.sql` |
| Historial: cada cambio de etapa, prioridad, responsable, próxima acción, fecha, LinkedIn o montos queda en `contact_events` | trigger `log_contact_changes` |

**Re-importar** actualiza los contactos por ID con los valores del archivo (pisa ediciones hechas en la app sobre esos campos), nunca borra contactos y nunca duplica la nota original.

## Tests

```bash
npm test          # normalizadores + reconciliación con el Excel real + migraciones SQL en PGlite
```
Los tests verifican, con fecha de corte 16/12/2026, que la app reproduce el Tablero del Excel: 2.734 activos, 88 respuestas, 33 oportunidades, 12 calientes, 444 vencidas/hoy.

## Diferencias intencionales con el Excel

- **"1 · Prospecto identificado"** (13 contactos): la fórmula AL del Excel compara `LEFT(H,14)` con un texto de 13 caracteres y nunca coincide, por eso los dejaba como *Contactado*. Acá quedan en *Sin etapa / Por contactar*.
- **ID 279 repetido** (filas 280 y 2710): el segundo (Diego Vellaio) recibe el ID 2744.
- **Agenda e Invitaciones** se calculan con una regla, no con listas fijas: una acción es "verificación de invitación" si el texto de próxima acción dice *revisar/verificar/esperar aceptación* o *enviar invitación/solicitud de conexión* y la etapa es 0–1.
