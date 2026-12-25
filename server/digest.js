/**
 * The newsletter: picks the reader's stories out of the news of a day or a week, writes the email in their
 * language, and sends each issue once. No LLM calls: titles and summaries are already in the database.
 */
import { CUTOFF_HOUR_UTC, briefingScore, currentEditionDate, issueNumber } from "./coffeed.js";
import { esc, eventPath, eventPathIn, hasLang } from "./seo.js";

const LOCALE = { en: "en-GB", uk: "uk-UA", es: "es-ES" };
const TEXT = {
  en: {
    daily: "Your morning tech news", weekly: "Your tech news of the week", mine: "Your topics", main: "The main news", rest: "Also in the news",
    none: "Nothing new about your topics this time.", open: "Open Defrag", manage: "Change topics or frequency", unsub: "Unsubscribe",
    why: "You get this email because you switched the newsletter on in your Defrag account.",
    codeSubject: (c) => `${c} is your Defrag code`, codeTitle: "Your sign-in code", codeText: "Enter it on the page where you asked for it. It works for 10 minutes.",
    codeIgnore: "If you did not ask for a code, ignore this email: nobody can sign in without it.",
    unsubTitle: "Stop the newsletter?", unsubText: "Your account and topics stay as they are.", unsubDone: "Done, no more newsletters.", unsubBad: "This link is not valid any more.", unsubError: "That did not work. Try again in a minute.", empty: "There is no news for this issue yet.",
  },
  uk: {
    daily: "Твої ранкові новини технологій", weekly: "Твої новини технологій за тиждень", mine: "Твої теми", main: "Головне", rest: "Також у новинах",
    none: "Цього разу про твої теми нічого нового.", open: "Відкрити Defrag", manage: "Змінити теми або частоту", unsub: "Відписатися",
    why: "Ти отримуєш цей лист, бо розсилку ввімкнено у твоєму кабінеті Defrag.",
    codeSubject: (c) => `${c}: твій код для Defrag`, codeTitle: "Твій код для входу", codeText: "Введи його на сторінці входу. Він діє 10 хвилин.",
    codeIgnore: "Якщо це не твій запит, просто не зважай на цей лист: без коду ніхто не увійде.",
    unsubTitle: "Вимкнути розсилку?", unsubText: "Кабінет і теми залишаться як були.", unsubDone: "Готово, листів більше не буде.", unsubBad: "Це посилання вже не діє.", unsubError: "Не вийшло. Спробуй ще раз за хвилину.", empty: "Для цього випуску ще немає новин.",
  },
  es: {
    daily: "Tus noticias de tecnología de la mañana", weekly: "Tus noticias de tecnología de la semana", mine: "Tus temas", main: "Lo principal", rest: "También en las noticias",
    none: "Esta vez no hay nada nuevo sobre tus temas.", open: "Abrir Defrag", manage: "Cambiar temas o frecuencia", unsub: "Darse de baja",
    why: "Recibes este correo porque activaste el boletín en tu cuenta de Defrag.",
    codeSubject: (c) => `${c} es tu código de Defrag`, codeTitle: "Tu código de acceso", codeText: "Escríbelo en la página donde lo pediste. Funciona durante 10 minutos.",
    codeIgnore: "Si no pediste ningún código, ignora este correo: nadie puede entrar sin él.",
    unsubTitle: "¿Cancelar el boletín?", unsubText: "Tu cuenta y tus temas se quedan como están.", unsubDone: "Listo, no recibirás más boletines.", unsubBad: "Este enlace ya no es válido.", unsubError: "No ha funcionado. Inténtalo de nuevo en un minuto.", empty: "Todavía no hay noticias para esta edición.",
  },
};
const textOf = (lang) => TEXT[lang] || TEXT.en;

/**
 * Which stories go in. "Your topics" are events about the reader's names (`matched`, from groupEvents) or of the
 * kinds they chose, names first; then the main news of the period, without repeats.
 */
export function selectStories(events, user, { mine: maxMine = 8, main: maxMain = 5 } = {}) {
  const types = new Set(user.types || []);
  const chosen = types.size > 0 || (user.stack || []).length > 0;
  const byScore = (a, b) => briefingScore(b) - briefingScore(a) || String(a.id).localeCompare(String(b.id));
  const mine = !chosen ? [] : events
    .filter((e) => (e.matched?.length && e.max_impact >= 30) || (types.has(e.event_type) && e.max_impact >= 50))
    .sort((a, b) => Boolean(b.matched?.length) - Boolean(a.matched?.length) || byScore(a, b))
    .slice(0, maxMine);
  const used = new Set(mine.map((e) => e.id));
  const main = events.filter((e) => e.max_impact >= 60 && !used.has(e.id)).sort(byScore).slice(0, chosen ? maxMain : maxMain + 3);
  return { chosen, mine, main };
}

const bullets = (text) => String(text || "").split("\n").map((l) => l.replace(/^[•\-*]\s*/, "").trim()).filter(Boolean);
const FONT = "font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const button = (href, text) => `<a href="${esc(href)}" style="display:inline-block;background:#232323;color:#ffffff;text-decoration:none;padding:12px 20px;font-size:14px;${FONT}">${esc(text)}</a>`;

const layout = (lang, title, body, footer = "") => `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f1eee7"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1eee7"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fbf9f4;border:1px solid #d9d5cb"><tr><td style="padding:28px 24px;color:#232323;${FONT}">
<div style="font-size:22px;font-weight:700;color:#b3261e;margin-bottom:20px">defrag</div>
${body}</td></tr></table>${footer}</td></tr></table></body></html>`;

function story(e, lang, site, big) {
  const has = lang !== "en" && hasLang(e, lang);
  const url = site + (has ? eventPathIn(lang, e) : eventPath(e));
  const title = has ? e[`title_${lang}`] : e.title;
  const lines = big ? bullets(has ? e[`summary_${lang}`] : e.summary).slice(0, 3) : [];
  const tags = (e.matched || []).slice(0, 3).join(", ");
  return {
    html: `<div style="padding:14px 0;border-top:1px solid #e4e0d6">${tags ? `<div style="font-size:12px;color:#8a5a22;margin-bottom:4px">${esc(tags)}</div>` : ""}` +
      `<a href="${esc(url)}" style="font-size:${big ? 18 : 16}px;line-height:1.3;font-weight:600;color:#232323;text-decoration:none">${esc(title)}</a>` +
      (lines.length ? `<ul style="margin:8px 0 0;padding-left:18px;font-size:14px;line-height:1.5;color:#4a4742">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : "") + "</div>",
    text: `${title}\n${lines.map((l) => `- ${l}\n`).join("")}${url}\n`,
  };
}

/** The whole email: { subject, html, text, headers }, or null when there is nothing worth sending. */
export function renderDigest(events, user, { kind, key, site }) {
  const lang = TEXT[user.lang] ? user.lang : "en";
  const t = textOf(lang);
  const picked = selectStories(events, user, kind === "weekly" ? { mine: 12, main: 7 } : undefined);
  const { chosen, mine, main } = picked;
  if (!mine.length && !main.length) return null;

  const day = new Date(`${key.slice(-10)}T12:00:00Z`).toLocaleDateString(LOCALE[lang], { day: "numeric", month: "long", timeZone: "UTC" });
  const heading = t[kind];
  const lead = mine[0] || main[0];
  const subject = `${lang !== "en" && hasLang(lead, lang) ? lead[`title_${lang}`] : lead.title} | Defrag`;
  const unsubUrl = `${site}/unsubscribe?t=${user.unsub_token}&l=${lang}`;
  const h2 = (s) => `<h2 style="margin:26px 0 8px;font-size:13px;letter-spacing:1px;text-transform:uppercase;color:#6b675f">${esc(s)}</h2>`;
  const sections = [];
  if (chosen) sections.push([t.mine, mine.map((e) => story(e, lang, site, true))]);
  if (main.length) sections.push([chosen && mine.length ? t.rest : t.main, main.map((e) => story(e, lang, site, !chosen || !mine.length))]);

  const html = layout(lang, subject,
    `<h1 style="margin:0;font-size:26px;line-height:1.2">${esc(heading)}</h1><div style="margin-top:6px;font-size:14px;color:#6b675f">${esc(day)}${kind === "daily" ? ` · Coffeed ${issueNumber(key.slice(-10))}` : ""}</div>` +
    sections.map(([title, list]) => h2(title) + (list.length ? list.map((s) => s.html).join("") : `<p style="font-size:14px;color:#6b675f">${esc(t.none)}</p>`)).join("") +
    `<div style="margin-top:24px">${button(`${site}/${lang === "en" ? "" : lang}`, t.open)}</div>`,
    `<div style="max-width:600px;padding:18px 12px;font-size:12px;line-height:1.6;color:#6b675f;${FONT}">${esc(t.why)}<br><a href="${esc(`${site}/account`)}" style="color:#6b675f">${esc(t.manage)}</a> · <a href="${esc(unsubUrl)}" style="color:#6b675f">${esc(t.unsub)}</a></div>`);
  const text = `${heading}, ${day}\n\n${sections.map(([title, list]) => `${title.toUpperCase()}\n\n${list.length ? list.map((s) => s.text).join("\n") : `${t.none}\n`}`).join("\n")}\n--\n${t.why}\n${t.manage}: ${site}/account\n${t.unsub}: ${unsubUrl}\n`;
  return { subject, html, text, headers: { "List-Unsubscribe": `<${unsubUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } };
}

export function renderCode(code, lang) {
  const t = textOf(lang);
  return {
    subject: t.codeSubject(code),
    html: layout(TEXT[lang] ? lang : "en", t.codeTitle, `<h1 style="margin:0;font-size:22px">${esc(t.codeTitle)}</h1><div style="margin:20px 0;font-size:36px;font-weight:700;letter-spacing:8px">${esc(code)}</div><p style="font-size:14px;line-height:1.5;color:#4a4742">${esc(t.codeText)}</p><p style="font-size:13px;line-height:1.5;color:#6b675f">${esc(t.codeIgnore)}</p>`),
    text: `${t.codeTitle}: ${code}\n\n${t.codeText}\n${t.codeIgnore}\n`,
  };
}

/** The page behind the unsubscribe link. Mail scanners open links, so only the button (a POST) unsubscribes. */
export function renderUnsubscribe(lang, state, action = "") {
  const t = textOf(lang);
  const l = TEXT[lang] ? lang : "en";
  const body = state === "ask"
    ? `<h1 style="margin:0;font-size:22px">${esc(t.unsubTitle)}</h1><p style="font-size:15px;color:#4a4742">${esc(t.unsubText)}</p><form method="post" action="${esc(action)}"><button style="background:#232323;color:#fff;border:0;padding:12px 20px;font-size:14px;cursor:pointer;${FONT}">${esc(t.unsub)}</button></form>`
    : `<h1 style="margin:0;font-size:22px">${esc({ done: t.unsubDone, error: t.unsubError }[state] || t.unsubBad)}</h1><p><a href="/" style="color:#232323">${esc(t.open)}</a></p>`;
  return layout(l, `${t.unsub} | Defrag`, body).replace("<title>", '<meta name="robots" content="noindex"><title>');
}

/** The preview of an issue that has no stories. */
export const renderNothing = (lang) => layout(TEXT[lang] ? lang : "en", "Defrag", `<p style="font-size:15px">${esc(textOf(lang).empty)}</p>`);

// ---- sending ---------------------------------------------------------------------------------

/** The issues due at `now`: the daily one, and on Mondays the weekly one. The key marks what a reader already got. */
export function dueIssues(now = Date.now()) {
  const date = currentEditionDate(now);
  const monday = new Date(`${date}T00:00:00Z`).getUTCDay() === 1;
  return [{ kind: "daily", key: `d-${date}` }, ...(monday ? [{ kind: "weekly", key: `w-${date}` }] : [])];
}

/** Sending hours: from the cutoff until noon UTC, so a restart in the evening does not send a morning email. */
export const inSendingHours = (now = Date.now()) => { const h = new Date(now).getUTCHours(); return h >= CUTOFF_HOUR_UTC && h < 12; };

/**
 * Sends every due issue. The reader is marked before the send, so nobody gets an issue twice; when the send
 * fails the mark is taken back and the next run tries again.
 */
export async function sendDigests({ store, eventsFor, send, site, max = 60, pauseMs = 250, now = Date.now }) {
  const report = { sent: 0, empty: 0, failed: 0, left: 0 };
  // weekly first: on a busy Monday the daily readers can wait for the next day, the weekly ones cannot
  for (const { kind, key } of dueIssues(now()).reverse()) {
    for (const user of await store.subscribers(kind, key)) {
      if (report.sent + report.failed >= max) { report.left++; continue; }
      let claimed = false;
      const before = user.digest_key ?? null;
      try {
        const mail = renderDigest(await eventsFor(user, kind), user, { kind, key, site });
        if (!mail) { report.empty++; continue; }
        claimed = await store.claim(user, key);
        if (!claimed) continue;
        await send({ to: user.email, ...mail, idempotencyKey: `${key}-${user.id}` });
        report.sent++;
      } catch (err) {
        report.failed++;
        console.error(`❌ newsletter ${key}:`, err.message);
        if (claimed) await store.update(user.id, { digest_key: before }).catch(() => {});
        if (err.quota) return report;
      }
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
    }
  }
  if (report.left) console.warn(`⚠️ newsletter: ${report.left} readers left out, the daily limit is ${max} emails`);
  return report;
}
