// Are You Going? — text alert signups.
//
// POST /subscribe  { phone, consent: true, community: "fort-smith", website: "" }
//   Saves the number to D1 (or turns it back on if it had unsubscribed)
//   and sends one welcome text.
//
// Nothing here ever returns the list of numbers. The weekly sender in
// GitHub Actions reads the database directly with the Cloudflare API token.

// Must match the checkbox wording on the site (assets/app.js → CONSENT_TEXT).
const CONSENT_TEXT = 'Receive updates from Are You Going? Message and data rates may apply. Reply STOP to cancel anytime.';

const WELCOME_TEXT =
  "Are You Going?: You're signed up for Fort Smith event texts, Mon & Fri mornings. " +
  'Msg & data rates may apply. Reply HELP for help, STOP to cancel.';

// Stop sending welcome texts if signups spike (someone scripting the form
// would otherwise run up the Twilio bill). Signups are still saved.
const WELCOME_LIMIT_PER_HOUR = 40;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim());
    const cors = allowed.includes(origin)
      ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type', 'Vary': 'Origin' }
      : {};
    const reply = (status, body) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...cors } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (url.pathname !== '/subscribe') return reply(404, { ok: false, error: 'Not found' });
    if (request.method !== 'POST') return reply(405, { ok: false, error: 'Use POST' });
    if (!allowed.includes(origin)) return reply(403, { ok: false, error: 'Signups only come from the site' });

    let input;
    try { input = await request.json(); } catch { return reply(400, { ok: false, error: 'Bad request' }); }

    // Hidden "website" field: people never fill it in, bots usually do.
    if (input.website) return reply(200, { ok: true, status: 'subscribed' });

    if (input.consent !== true) return reply(400, { ok: false, error: 'Please tick the box to agree to the texts.' });

    const phone = normalizePhone(input.phone);
    if (!phone) return reply(400, { ok: false, error: 'Enter a 10-digit phone number, like 867-555-1234.' });

    const communities = (env.COMMUNITIES || '').split(',').map((s) => s.trim());
    const community = input.community || communities[0];
    if (!communities.includes(community)) return reply(400, { ok: false, error: 'Unknown community.' });

    const now = new Date().toISOString();
    const existing = await env.DB
      .prepare('SELECT status FROM subscribers WHERE phone = ? AND community = ?')
      .bind(phone, community).first();

    if (existing && existing.status === 'active') return reply(200, { ok: true, status: 'already' });

    await env.DB.prepare(
      `INSERT INTO subscribers (phone, community, status, consent_text, source, created_at, updated_at)
       VALUES (?1, ?2, 'active', ?3, ?4, ?5, ?5)
       ON CONFLICT (phone, community) DO UPDATE SET
         status = 'active', consent_text = excluded.consent_text, source = excluded.source,
         updated_at = excluded.updated_at, unsubscribed_at = NULL`
    ).bind(phone, community, CONSENT_TEXT, origin + '/', now).run();

    const recent = await env.DB
      .prepare("SELECT COUNT(*) AS n FROM subscribers WHERE updated_at > ?")
      .bind(new Date(Date.now() - 3600e3).toISOString()).first();
    if ((recent?.n ?? 0) <= WELCOME_LIMIT_PER_HOUR) {
      try { await sendText(env, phone, WELCOME_TEXT); }
      catch (err) { console.log('Welcome text not sent: ' + err.message); }
    }

    return reply(200, { ok: true, status: existing ? 'resubscribed' : 'subscribed' });
  },
};

// Accepts 867-555-1234, (867) 555-1234, 1 867 555 1234, +18675551234.
// Returns +18675551234, or null for anything that isn't a Canada/US number.
function normalizePhone(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1);
  if (d.length !== 10) return null;
  if (!/^[2-9]\d\d[2-9]\d{6}$/.test(d)) return null;
  return '+1' + d;
}

async function sendText(env, to, body) {
  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM_NUMBER) {
    throw new Error('Twilio secrets not set');
  }
  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${env.TWILIO_ACCOUNT_SID}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + btoa(env.TWILIO_ACCOUNT_SID + ':' + env.TWILIO_AUTH_TOKEN),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: env.TWILIO_FROM_NUMBER, Body: body }),
    }
  );
  if (!res.ok) throw new Error('Twilio ' + res.status + ': ' + (await res.text()).slice(0, 200));
}
