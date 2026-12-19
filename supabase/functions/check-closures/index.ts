// ============================================================
// Botkhabar — check-closures (Supabase Edge Function)
//
// Polls public Telegram channels for school-closure news about
// Tehran / Alborz, verifies it via the configured API, and
// announces it to the target group (message + pin).
//
// Config (API url/key, target group, keywords) lives in the
// bk_settings table and is editable from the bot admin panel.
// ============================================================

import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
// Fallbacks — primary config is in bk_settings (editable via the bot panel)
const ENV_GROUP_ID = Deno.env.get("TARGET_GROUP_ID") ?? "";
const ENV_API_URL = Deno.env.get("VERIFY_API_URL") ?? "";
const ENV_API_KEY = Deno.env.get("VERIFY_API_KEY") ?? "";

const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

// ---------------- Persian helpers ----------------

function normalizeFa(text: string): string {
  return text
    .replace(/ي/g, "ی") // Arabic yeh  -> Persian yeh
    .replace(/ك/g, "ک") // Arabic kaf  -> Persian kaf
    .replace(/‌/g, " ") // ZWNJ -> space, so "تعطیل‌می‌شود" == "تعطیل می‌شود"
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function matchedKeywords(text: string, keywords: string[]): string[] {
  const norm = normalizeFa(text);
  return keywords.filter((k) => norm.includes(normalizeFa(k)));
}

async function sha256Hex(input: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(input));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// ---------------- Telegram public page parsing ----------------

interface TgMessage {
  id: number;
  text: string;
  url: string;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(parseInt(n, 10)));
}

function parseChannelPage(html: string, username: string): TgMessage[] {
  const out: TgMessage[] = [];
  const chunks = html.split('data-post="');
  for (const chunk of chunks.slice(1)) {
    const head = chunk.match(/^[^"/]+\/(\d+)"/);
    if (!head) continue;
    const id = parseInt(head[1], 10);

    const textMatch = chunk.match(/tgme_widget_message_text[^>]*>([\s\S]*?)<\/div>/);
    if (!textMatch) continue; // service / media-only message without text
    const text = decodeEntities(
      textMatch[1].replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, ""),
    ).trim();
    if (!text) continue;

    out.push({ id, text, url: `https://t.me/${username}/${id}` });
  }
  return out;
}

// ---------------- Verification API ----------------
// TODO: adapt request/response to the real API once its docs are provided.
// Temporary contract: POST { text, province } -> JSON with an explicit positive field.
async function verifyWithApi(
  text: string,
  province: string,
  apiUrl: string,
  apiKey: string,
): Promise<{ ok: boolean; raw: unknown }> {
  if (!apiUrl) {
    // Fail closed: never send an announcement unless an API is configured.
    return { ok: false, raw: { error: "Verification API is not configured" } };
  }
  try {
    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
      },
      body: JSON.stringify({ text, province }),
    });
    const raw = await res.json().catch(() => ({}));
    // Fail closed until the real API contract is wired in. Only explicit positive
    // fields count; a successful HTTP response alone is not proof of closure.
    const result = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const explicitlyVerified = result.verified === true || result.is_closed === true || result.closed === true;
    return { ok: res.ok && explicitlyVerified, raw };
  } catch (e) {
    return { ok: false, raw: { error: String(e) } };
  }
}

// ---------------- Telegram Bot API ----------------

async function tg(method: string, body: Record<string, unknown>): Promise<any> {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return await res.json().catch(() => ({}));
}

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatAnnouncement(msg: TgMessage, sourceTitle: string): string {
  return [
    "🚨 <b>اطلاعیه تعطیلی مدارس</b>",
    "",
    esc(msg.text),
    "",
    `🔗 <a href="${msg.url}">مشاهده خبر اصلی</a>`,
    `📢 منبع: ${esc(sourceTitle)}`,
  ].join("\n");
}

// ---------------- Main ----------------

Deno.serve(async (_req) => {
  const stats = { channels: 0, checked: 0, matched: 0, announced: 0, duplicates: 0 };
  try {
    if (!BOT_TOKEN) {
      return json({ ok: false, error: "BOT_TOKEN secret is not set" }, 500);
    }

    const { data: channels, error: chErr } = await supabase
      .from("bk_channels")
      .select("*")
      .eq("is_active", true);
    if (chErr) throw chErr;

    const { data: settingRows } = await supabase.from("bk_settings").select("*");
    const settings: Record<string, any> = Object.fromEntries(
      (settingRows ?? []).map((r) => [r.key, r.value]),
    );
    const closureKw: string[] = settings.closure_keywords ?? ["تعطیل"];
    const provinceKw: string[] = settings.province_keywords ?? ["تهران", "البرز", "کرج"];
    const schoolKw: string[] = settings.school_keywords ?? ["مدرسه", "مدارس", "آموزش و پرورش", "امتحان"];
    const TARGET_GROUP_ID = String(settings.target_group_id || ENV_GROUP_ID || "");
    const apiUrl = String(settings.api_url || ENV_API_URL || "");
    const apiKey = String(settings.api_key || ENV_API_KEY || "");

    if (!TARGET_GROUP_ID) {
      return json({ ok: false, error: "target_group_id is not set (set it from the bot panel)" }, 500);
    }

    for (const ch of channels ?? []) {
      stats.channels++;

      let html = "";
      try {
        const res = await fetch(`https://t.me/s/${ch.username}`, {
          headers: { "User-Agent": "Mozilla/5.0 (compatible; Botkhabar/1.0)" },
        });
        if (!res.ok) continue;
        html = await res.text();
      } catch {
        continue;
      }

      const messages = parseChannelPage(html, ch.username);
      if (!messages.length) continue;
      const maxId = Math.max(...messages.map((m) => m.id));

      // First run for a channel: set baseline only, don't announce history.
      if (!ch.last_message_id) {
        await supabase.from("bk_channels").update({ last_message_id: maxId }).eq("id", ch.id);
        continue;
      }

      const fresh = messages
        .filter((m) => m.id > ch.last_message_id)
        .sort((a, b) => a.id - b.id);

      for (const msg of fresh) {
        stats.checked++;
        const hitClosure = matchedKeywords(msg.text, closureKw);
        const hitProvince = matchedKeywords(msg.text, provinceKw);
        const hitSchool = matchedKeywords(msg.text, schoolKw);
        const isCandidate = hitClosure.length > 0 && hitProvince.length > 0 && hitSchool.length > 0;
        const textHash = await sha256Hex(normalizeFa(msg.text));

        const { data: inserted, error: insErr } = await supabase
          .from("bk_processed_messages")
          .insert({
            channel_id: ch.id,
            message_id: msg.id,
            message_url: msg.url,
            text: msg.text,
            text_hash: textHash,
            matched: isCandidate,
            matched_keywords: [...hitClosure, ...hitProvince, ...hitSchool],
            verification_status: isCandidate ? "pending" : "skipped",
          })
          .select("id")
          .single();
        if (insErr) continue; // already processed -> dedup
        if (!isCandidate) continue;
        stats.matched++;

        // Cross-channel duplicate check: same text already verified in the last 2 hours?
        const since = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
        const { data: dup } = await supabase
          .from("bk_processed_messages")
          .select("id")
          .eq("text_hash", textHash)
          .eq("verification_status", "verified")
          .gte("created_at", since)
          .limit(1);
        if (dup && dup.length > 0) {
          stats.duplicates++;
          await supabase.from("bk_processed_messages")
            .update({ verification_status: "duplicate" })
            .eq("id", inserted.id);
          continue;
        }

        const verdict = await verifyWithApi(msg.text, hitProvince[0], apiUrl, apiKey);
        await supabase.from("bk_processed_messages")
          .update({
            verification_status: verdict.ok ? "verified" : "rejected",
            verification_response: verdict.raw,
          })
          .eq("id", inserted.id);
        if (!verdict.ok) continue;

        const tgRes = await tg("sendMessage", {
          chat_id: TARGET_GROUP_ID,
          text: formatAnnouncement(msg, ch.title ?? ch.username),
          parse_mode: "HTML",
        });
        const groupMsgId = tgRes?.result?.message_id ?? null;

        await supabase.from("bk_announcements").insert({
          processed_message_id: inserted.id,
          group_chat_id: TARGET_GROUP_ID,
          group_message_id: groupMsgId,
          status: tgRes?.ok ? "sent" : "failed",
          error: tgRes?.ok ? null : (tgRes?.description ?? "sendMessage failed"),
        });

        if (tgRes?.ok) {
          stats.announced++;
          // Pin so the announcement stays on top (and notifies members).
          await tg("pinChatMessage", {
            chat_id: TARGET_GROUP_ID,
            message_id: groupMsgId,
            disable_notification: false,
          });
        }
      }

      await supabase.from("bk_channels").update({ last_message_id: maxId }).eq("id", ch.id);
    }

    return json({ ok: true, ...stats });
  } catch (e) {
    return json({ ok: false, error: String(e), ...stats }, 500);
  }
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
