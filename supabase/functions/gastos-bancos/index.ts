import { tratar } from './tratar.ts'

Deno.serve(req => tratar(req, {
  id: Deno.env.get('GASTOS_PLUGGY_CLIENT_ID'), segredo: Deno.env.get('GASTOS_PLUGGY_CLIENT_SECRET'), supabase: Deno.env.get('SUPABASE_URL')!,
}, fetch))
