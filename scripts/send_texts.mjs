// Sends the Are You Going? text alert. Run by .github/workflows/texts.yml.
//
//   Monday 9:30 AM  -> events Monday to Friday   ("... this week.")
//   Friday 9:30 AM  -> events Friday to Sunday   ("... this weekend.")
//   By hand         -> this week, this weekend, or your own message
//
// Settings come from environment variables (the workflow sets them):
//   MODE      auto | week | weekend | custom
//   MESSAGE   text for MODE=custom
//   DRY_RUN   "true" = build the message and count subscribers, send nothing
//   SCHEDULE  the cron line that started a scheduled run (empty when run by hand)
//   NOW       optional ISO time, to test what a given day would send
// plus TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER,
//      CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID.
//
// The repo is public, so Actions logs are too: phone numbers are never printed in full.

import { readFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Fort Smith has been on UTC-6 year-round since Nov 2026 (the NWT stopped changing clocks).
// A fixed offset avoids depending on how up to date the server's time zone data is.
// (Etc/GMT+6 really does mean UTC-6; the sign is reversed in these names.)
const TZ = 'Etc/GMT+6';
const COMMUNITY = 'fort-smith';
const SITE = 'areyougoing.ca';
const SEND_AT = '09:30';                  // local time for scheduled texts
const SKIP_CATEGORIES = new Set(['notice']);
const MAX_CHARS = 160;                    // one SMS segment

const env = process.env;
const dryRun = String(env.DRY_RUN).toLowerCase() === 'true';
const now = env.NOW ? new Date(env.NOW) : new Date();

// ---------- dates in Fort Smith time ----------

function localParts(date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, weekday: p.weekday };
}
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function addDays(ymd, n) {
  const d = new Date(ymd + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// ---------- the message ----------

// Keep to the plain SMS alphabet: one curly apostrophe or emoji would cut
// a text from 160 characters to 70 and double the cost.
const GSM = '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà';
function plainText(s) {
  s = String(s)
    .replace(/[‘’ʼ′]/g, "'").replace(/[“”″]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...')
    .replace(/[[{]/g, '(').replace(/[\]}]/g, ')').replace(/\s+/g, ' ').trim();
  return [...s].map((c) => (GSM.includes(c) ? c : c.normalize('NFD').replace(/[̀-ͯ]/g, '')))
    .filter((c) => GSM.includes(c)).join('');
}

function eventsBetween(first, last) {
  const data = JSON.parse(readFileSync(path.join(ROOT, 'data/events.json'), 'utf8'));
  const seen = new Set();
  return (data.events || [])
    .filter((e) => e.start && !SKIP_CATEGORIES.has(e.category))
    .filter((e) => {
      const s = e.start.slice(0, 10), f = (e.end || e.start).slice(0, 10);
      return s <= last && f >= first;
    })
    .sort((a, b) => a.start.localeCompare(b.start))
    .map((e) => plainText(e.short || e.title))
    .filter((name) => name && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase()));
}

function digest(names, when) {
  const tail = ` ${when}. Are You Going? ${SITE} Reply STOP to opt out`;
  for (let k = names.length; k >= 1; k--) {
    const shown = names.slice(0, k);
    const list = k < names.length
      ? shown.join(', ') + ' & more'
      : k === 1 ? shown[0] : shown.slice(0, -1).join(', ') + ' & ' + shown[k - 1];
    const body = list + tail;
    if (body.length <= MAX_CHARS) return body;
  }
  // Even one name is too long: shorten it.
  const room = MAX_CHARS - (' & more' + tail).length;
  return names[0].slice(0, room - 3).trimEnd() + '...' + (names.length > 1 ? ' & more' : '') + tail;
}

// ---------- database (Cloudflare D1, via wrangler) ----------

function sql(command) {
  const out = execFileSync('npx', ['--yes', 'wrangler@4', 'd1', 'execute', 'areyougoing', '--remote', '--json', '--command', command],
    { cwd: path.join(ROOT, 'worker'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 50e6 });
  const parsed = JSON.parse(out.slice(out.indexOf('[')));
  return parsed[parsed.length - 1];
}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const mask = (p) => '***-***-' + p.slice(-4);

// ---------- Twilio ----------

async function sendText(to, body) {
  const sid = env.TWILIO_ACCOUNT_SID;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: {
      Authorization: 'Basic ' + Buffer.from(sid + ':' + env.TWILIO_AUTH_TOKEN).toString('base64'),
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ To: to, From: env.TWILIO_FROM_NUMBER, Body: body }),
  });
  if (res.ok) return { ok: true };
  const err = await res.json().catch(() => ({}));
  return { ok: false, code: err.code, message: err.message || res.statusText };
}

// ---------- run ----------

function summary(lines) {
  const text = lines.join('\n');
  console.log(text);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, text + '\n');
}

async function main() {
  const local = localParts(now);
  const dow = DAYS.indexOf(local.weekday);
  let mode = env.MODE || 'auto';
  const scheduled = Boolean(env.SCHEDULE);

  if (scheduled) {
    // Safety check: only the run that lands on 9:30 in Fort Smith sends.
    const [min, hour] = env.SCHEDULE.trim().split(/\s+/);
    const slot = new Date(now); slot.setUTCHours(Number(hour), Number(min), 0, 0);
    if (localParts(slot).time !== SEND_AT) {
      console.log(`Skipping: this run's slot is ${localParts(slot).time} in Fort Smith, not ${SEND_AT}.`);
      return;
    }
    mode = dow === 1 ? 'week' : dow === 5 ? 'weekend' : null;
    if (!mode) { console.log('Skipping: scheduled texts only go out Monday and Friday.'); return; }
  } else if (mode === 'auto') {
    mode = dow >= 1 && dow <= 4 ? 'week' : 'weekend';
  }

  let body, kind;
  if (mode === 'custom') {
    if (!env.MESSAGE || !env.MESSAGE.trim()) throw new Error('Custom mode needs a message.');
    body = plainText(env.MESSAGE);
    if (!/STOP/i.test(body)) body += ' -Are You Going? Reply STOP to opt out';
    kind = 'custom';
  } else {
    // "week": today through Friday (next Mon-Fri if run on a weekend).
    // "weekend": today through Sunday (the coming Fri-Sun if run Mon-Thu).
    let first = local.date, last;
    if (mode === 'week') {
      if (dow === 0 || dow === 6) first = addDays(local.date, dow === 6 ? 2 : 1);
      last = addDays(first, 5 - DAYS.indexOf(localParts(new Date(first + 'T18:00:00Z')).weekday));
    } else {
      if (dow >= 1 && dow <= 4) first = addDays(local.date, 5 - dow);
      last = addDays(first, (7 - DAYS.indexOf(localParts(new Date(first + 'T18:00:00Z')).weekday)) % 7);
    }
    const names = eventsBetween(first, last);
    console.log(`Events ${first} to ${last}: ${names.length ? names.join(' | ') : 'none'}`);
    if (!names.length) { summary([`### No text sent`, `No events listed ${first} to ${last}.`]); return; }
    body = digest(names, mode === 'week' ? 'this week' : 'this weekend');
    kind = mode;
  }

  const segments = body.length <= 160 ? 1 : Math.ceil(body.length / 153);
  const haveDb = env.CLOUDFLARE_API_TOKEN && env.CLOUDFLARE_ACCOUNT_ID;
  if (!haveDb && dryRun) {
    summary(['### Dry run (no database access)', '', '> ' + body, '', `${body.length} characters, ${segments} segment(s).`]);
    return;
  }

  const phones = sql(`SELECT phone FROM subscribers WHERE community = ${q(COMMUNITY)} AND status = 'active' ORDER BY id`)
    .results.map((r) => r.phone);

  if (dryRun) {
    summary(['### Dry run: nothing sent', '', '> ' + body, '',
      `${body.length} characters, ${segments} segment(s). Would go to ${phones.length} subscriber(s).`]);
    return;
  }
  if (!phones.length) { summary(['### No text sent', 'Nobody is signed up yet.']); return; }

  // Claim this send first, so a second run on the same day can't text everyone twice.
  const logKind = scheduled ? kind : `${kind}:${now.toISOString()}`;
  // created_at doubles as a claim ticket: if the row holds our ticket, this run owns the send.
  const ticket = new Date().toISOString() + '#' + Math.random().toString(36).slice(2, 10);
  sql(`INSERT OR IGNORE INTO sends (community, kind, local_date, body, recipients, created_at)
    VALUES (${q(COMMUNITY)}, ${q(logKind)}, ${q(local.date)}, ${q(body)}, 0, ${q(ticket)})`);
  const owner = sql(`SELECT created_at FROM sends WHERE community = ${q(COMMUNITY)} AND kind = ${q(logKind)} AND local_date = ${q(local.date)}`);
  if (owner.results?.[0]?.created_at !== ticket) {
    summary([`### Already sent`, `The ${kind} text for ${local.date} went out earlier. Nothing sent.`]);
    return;
  }

  let sent = 0; const failed = []; const optedOut = []; const invalid = [];
  for (const phone of phones) {
    const r = await sendText(phone, body);
    if (r.ok) { sent++; continue; }
    if (r.code === 21610) optedOut.push(phone);                  // replied STOP
    else if ([21211, 21614, 21217].includes(r.code)) invalid.push(phone);
    failed.push(`${mask(phone)}: ${r.code || ''} ${r.message}`);
  }

  const now2 = q(new Date().toISOString());
  const list = (arr) => arr.filter((p) => /^\+1\d{10}$/.test(p)).map(q).join(', ');
  if (optedOut.length) sql(`UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = ${now2}, updated_at = ${now2}
    WHERE community = ${q(COMMUNITY)} AND phone IN (${list(optedOut)})`);
  if (invalid.length) sql(`UPDATE subscribers SET status = 'invalid', updated_at = ${now2}
    WHERE community = ${q(COMMUNITY)} AND phone IN (${list(invalid)})`);
  sql(`UPDATE sends SET recipients = ${sent} WHERE community = ${q(COMMUNITY)} AND kind = ${q(logKind)} AND local_date = ${q(local.date)}`);

  summary([`### Sent to ${sent} of ${phones.length}`, '', '> ' + body, '',
    optedOut.length ? `${optedOut.length} had replied STOP and are now marked unsubscribed.` : '',
    invalid.length ? `${invalid.length} number(s) aren't textable and are now marked invalid.` : '',
    failed.length ? 'Problems:\n' + failed.map((f) => '- ' + f).join('\n') : ''].filter(Boolean));
  if (sent === 0) process.exitCode = 1;
}

export { digest, eventsBetween, plainText, localParts };
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => { console.error(err.message); process.exit(1); });
}
