const site = 'https://storfot.github.io/iksubrannboll/';
const headers = {
  'Access-Control-Allow-Origin': new URL(site).origin,
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
};

function reply(status: number, message?: string) {
  return new Response(JSON.stringify(message ? { message } : { ok: true }), { status, headers });
}

Deno.serve(async request => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (request.method !== 'POST') return reply(405);
  const authorization = request.headers.get('Authorization');
  if (!authorization) return reply(401, 'Logga in igen.');
  const input = await request.json().catch(() => null);
  const name = typeof input?.name === 'string' ? input.name.trim() : '';
  const email = typeof input?.email === 'string' ? input.email.trim().toLowerCase() : '';
  const role = input?.role;
  if (name.length < 2 || name.length > 100 || email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      !['member', 'cup_admin', 'super_admin'].includes(role)) {
    return reply(400, 'Kontrollera namn, e-postadress och roll.');
  }

  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  try {
    const prepared = await fetch(url + '/rest/v1/rpc/prepare_organizer_invitation', {
      method: 'POST',
      headers: { apikey: anonKey, Authorization: authorization, 'Content-Type': 'application/json' },
      body: JSON.stringify({ invitee_email: email, invitee_role: role }),
    });
    if (!prepared.ok) {
      const error = await prepared.json().catch(() => null);
      return reply(403, error?.code === 'P0001' ? error.message : 'Huvudadministratörsbehörighet krävs.');
    }

    const invite = await fetch(url + '/auth/v1/invite?redirect_to=' + encodeURIComponent(site), {
      method: 'POST',
      headers: { apikey: serviceKey, Authorization: 'Bearer ' + serviceKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, data: { full_name: name } }),
    });
    if (!invite.ok) return reply(502, 'Inbjudningsmejlet kunde inte skickas. Kontrollera användarlistan innan du försöker igen.');
    return reply(200);
  } catch {
    return reply(502, 'Kunde inte kontakta kontotjänsten. Försök igen.');
  }
});
