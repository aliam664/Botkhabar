import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const GEMINI_KEY_FALLBACK = Deno.env.get("GEMINI_API_KEY") ?? "";
const OWNER_ID = Number(Deno.env.get("OWNER_ID") ?? "7999822666");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

async function logEvent(event: {
  eventType: string;
  level?: "debug" | "info" | "warn" | "error";
  summary: string;
  updateId?: number | null;
  details?: Record<string, unknown>;
}) {
  try {
    const { error } = await supabase.from("bk_event_logs").insert({
      event_type: event.eventType,
      level: event.level ?? "info",
      source: "bot-webhook",
      summary: event.summary.slice(0, 500),
      telegram_update_id: event.updateId ?? null,
      details: event.details ?? {},
    });
    if (error)
      console.error("audit log insert failed", event.eventType, error.message);
  } catch (error) {
    console.error(
      "audit log exception",
      event.eventType,
      error instanceof Error ? error.name : "unknown",
    );
  }
}

async function tg(method: string, body: Record<string, unknown>): Promise<any> {
  const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return await r.json().catch(() => ({}));
}
const esc = (s: unknown) =>
  String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const button = (text: string, data: string) => ({ text, callback_data: data });
const markup = (rows: any[][]) => ({ inline_keyboard: rows });
const send = (chat: number, text: string, reply_markup?: any) =>
  tg("sendMessage", {
    chat_id: chat,
    text,
    parse_mode: "HTML",
    reply_markup,
    disable_web_page_preview: true,
  });
const edit = (
  chat: number,
  message: number,
  text: string,
  reply_markup?: any,
) =>
  tg("editMessageText", {
    chat_id: chat,
    message_id: message,
    text,
    parse_mode: "HTML",
    reply_markup,
    disable_web_page_preview: true,
  });
const answer = (id: string, text?: string) =>
  tg("answerCallbackQuery", { callback_query_id: id, text });
const back = [button("🔙 بازگشت", "menu")];

async function settings(): Promise<Record<string, any>> {
  const { data } = await supabase.from("bk_settings").select("*");
  return Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
}
async function save(key: string, value: unknown) {
  const { error } = await supabase.from("bk_settings").upsert({ key, value });
  if (error) throw error;
}
async function setState(step: string) {
  await supabase.from("bk_bot_state").upsert({
    user_id: OWNER_ID,
    step,
    data: {},
    updated_at: new Date().toISOString(),
  });
}
async function getState() {
  const { data } = await supabase
    .from("bk_bot_state")
    .select("step")
    .eq("user_id", OWNER_ID)
    .maybeSingle();
  return data?.step as string | undefined;
}
async function clearState() {
  await supabase.from("bk_bot_state").delete().eq("user_id", OWNER_ID);
}

const homeText = "🤖 <b>پنل مدیریت Botkhabar</b>\n\nبخش موردنظرت رو انتخاب کن:";
const homeKb = () =>
  markup([
    [button("📰 ارسال آخرین خلاصه", "latest_digest")],
    [button("📡 کانال‌ها", "channels"), button("✨ Gemini", "api")],
    [button("🔑 کلمات کلیدی", "keywords"), button("⚙️ گروه مقصد", "group")],
    [button("📊 وضعیت", "status"), button("🧪 تست", "test")],
  ]);
async function showHome(chat: number, message?: number) {
  if (message) return edit(chat, message, homeText, homeKb());
  return send(chat, homeText, homeKb());
}
async function showChannels(chat: number, message?: number) {
  const { data } = await supabase.from("bk_channels").select("*").order("id");
  const rows: any[][] = [];
  let text = "📡 <b>کانال‌ها</b>\n\n";
  if (!data?.length) text += "هنوز کانالی اضافه نشده.\n";
  for (const c of data ?? []) {
    text += `@${esc(c.username)} — ${c.is_active ? "فعال ✅" : "متوقف ⏸️"}\n`;
    rows.push([
      button(c.is_active ? "⏸️" : "▶️", `toggle:${c.id}`),
      button("🗑 حذف", `delete:${c.id}`),
    ]);
  }
  rows.push([button("➕ افزودن کانال", "add_channel")], back);
  return message
    ? edit(chat, message, text, markup(rows))
    : send(chat, text, markup(rows));
}
async function showApi(chat: number, message?: number) {
  const s = await settings();
  const configured = Boolean(
    s.gemini_api_key || s.api_key || GEMINI_KEY_FALLBACK,
  );
  const model = s.gemini_model || "gemini-3.5-flash-lite";
  const text = `✨ <b>راستی‌آزمایی هوشمند Gemini</b>\n\nکلید API: ${configured ? "تنظیم شده ✅" : "تنظیم نشده؛ در Supabase Secrets با نام GEMINI_API_KEY ثبت شود"}\nمدل: <code>${esc(model)}</code>\n\nفقط خبرهای تعطیلی مدارس برای همه استان‌ها بررسی می‌شوند؛ خبرهای تهران و البرز پین می‌شوند. خبر تکراری با اطلاعات تازه به‌صورت پاسخ به اعلان قبلی فرستاده می‌شود.`;
  const kb = markup([
    [
      button("🧠 تغییر مدل", "gemini_model"),
      button("🧪 تست Gemini", "api_test"),
    ],
    back,
  ]);
  return message ? edit(chat, message, text, kb) : send(chat, text, kb);
}
async function showKeywords(chat: number, message?: number) {
  const s = await settings();
  const list = (x: any) => (Array.isArray(x) ? x.map(esc).join("، ") : "—");
  const text = `🔑 <b>کلمات کلیدی</b>\n\nتعطیلی: ${list(s.closure_keywords)}\nاستان‌ها: ${list(s.province_keywords)}\nمدارس: ${list(s.school_keywords)}`;
  const kb = markup([
    [button("ویرایش تعطیلی", "kw_closure")],
    [button("ویرایش استان‌ها", "kw_province")],
    [button("ویرایش مدارس", "kw_school")],
    back,
  ]);
  return message ? edit(chat, message, text, kb) : send(chat, text, kb);
}
async function showGroup(chat: number, message?: number) {
  const s = await settings();
  const text = `⚙️ <b>گروه مقصد</b>\n\nآیدی فعلی: <code>${esc(s.target_group_id || "تنظیم نشده")}</code>\n\nربات باید در گروه ادمین باشد و اجازه ارسال و پین داشته باشد.`;
  const kb = markup([[button("✏️ ثبت/تغییر آیدی گروه", "set_group")], back]);
  return message ? edit(chat, message, text, kb) : send(chat, text, kb);
}
async function showStatus(chat: number, message?: number) {
  const [channels, messages, announcements, events, digest] = await Promise.all(
    [
      supabase.from("bk_channels").select("id", { count: "exact", head: true }),
      supabase
        .from("bk_processed_messages")
        .select("id", { count: "exact", head: true }),
      supabase
        .from("bk_announcements")
        .select("id", { count: "exact", head: true }),
      supabase
        .from("bk_event_logs")
        .select("created_at,level,summary,event_type")
        .order("created_at", { ascending: false })
        .limit(6),
      supabase
        .from("bk_digests")
        .select("status,period_end,source_count,prompt_tokens,output_tokens")
        .order("period_end", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ],
  );
  const levelIcon: Record<string, string> = {
    info: "ℹ️",
    warn: "⚠️",
    error: "❌",
    debug: "🔹",
  };
  const recentEvents = (events.data ?? []).map((event) => {
    const when = new Date(event.created_at).toLocaleString("fa-IR", {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: "Asia/Tehran",
    });
    return `${levelIcon[event.level] ?? "•"} ${esc(event.summary)} <i>(${when})</i>`;
  });
  const latestDigest = digest.data
    ? `${esc(digest.data.status)}؛ ${digest.data.source_count} پیام، ${digest.data.prompt_tokens + digest.data.output_tokens} توکن`
    : "هنوز ساخته نشده";
  const text = `📊 <b>وضعیت</b>\n\nکانال‌ها: ${channels.count ?? 0}\nپیام‌های بررسی‌شده: ${messages.count ?? 0}\nاطلاعیه‌ها: ${announcements.count ?? 0}\nپایش تعطیلی: هر دقیقه\nخلاصهٔ خبرها: هر ساعت — ${latestDigest}\n\n<b>رویدادهای اخیر</b>\n${recentEvents.length ? recentEvents.join("\n") : "هنوز رویدادی ثبت نشده."}`;
  return message
    ? edit(chat, message, text, markup([back]))
    : send(chat, text, markup([back]));
}
async function showTest(chat: number, message?: number) {
  const kb = markup([
    [button("✉️ پیام تست به گروه", "test_send")],
    [button("▶️ اجرای بررسی", "test_run")],
    back,
  ]);
  const text = "🧪 تست ارسال به گروه یا اجرای بررسی کانال‌ها.";
  return message ? edit(chat, message, text, kb) : send(chat, text, kb);
}

async function callback(cb: any, updateId?: number) {
  const chat = cb.message?.chat?.id;
  const message = cb.message?.message_id;
  const data = String(cb.data ?? "");
  await logEvent({
    eventType: "admin_callback",
    updateId,
    summary: "کنش پنل مدیریتی دریافت شد.",
    details: { action: data.split(":")[0] || "unknown" },
  });
  await answer(cb.id);
  if (!chat || !message) return;
  if (data === "menu" || data === "cancel") {
    await clearState();
    return showHome(chat, message);
  }
  if (data === "channels") return showChannels(chat, message);
  if (data === "api") return showApi(chat, message);
  if (data === "keywords") return showKeywords(chat, message);
  if (data === "group") return showGroup(chat, message);
  if (data === "status") return showStatus(chat, message);
  if (data === "test") return showTest(chat, message);
  if (data === "latest_digest") {
    const s = await settings();
    const groupId = String(s.target_group_id || "");
    if (!groupId) {
      return edit(
        chat,
        message,
        "اول گروه مقصد را از بخش تنظیمات ثبت کن.",
        markup([back]),
      );
    }
    const { data: digest, error } = await supabase
      .from("bk_digests")
      .select("summary_html,period_start,period_end,sent_at")
      .eq("status", "sent")
      .order("period_end", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    if (!digest?.summary_html) {
      return edit(
        chat,
        message,
        "هنوز خلاصهٔ خبری ساعتی در گروه ارسال نشده است.",
        markup([back]),
      );
    }
    const sent = await tg("sendMessage", {
      chat_id: groupId,
      text: digest.summary_html,
      parse_mode: "HTML",
      disable_web_page_preview: true,
    });
    await logEvent({
      eventType: sent?.ok
        ? "digest_manual_resent"
        : "digest_manual_resend_failed",
      level: sent?.ok ? "info" : "error",
      updateId,
      summary: sent?.ok
        ? "مدیر آخرین خلاصهٔ خبری را دوباره به گروه فرستاد."
        : "ارسال دوبارهٔ خلاصهٔ خبری ناموفق بود.",
      details: { error_code: sent?.error_code ?? null },
    });
    return edit(
      chat,
      message,
      sent?.ok
        ? "✅ آخرین خلاصه به گروه فرستاده شد؛ برای این کار درخواست Gemini مصرف نشد."
        : `❌ ارسال نشد: ${esc(sent?.description ?? "خطای تلگرام")}`,
      markup([back]),
    );
  }
  if (data === "add_channel") {
    await setState("channel");
    return edit(
      chat,
      message,
      "یوزرنیم کانال یا لینک عمومی آن را بفرست (مثلاً <code>khabari_18</code>).",
      markup([[button("لغو", "cancel")]]),
    );
  }
  if (data.startsWith("toggle:")) {
    const id = Number(data.split(":")[1]);
    const { data: row } = await supabase
      .from("bk_channels")
      .select("is_active")
      .eq("id", id)
      .single();
    if (row)
      await supabase
        .from("bk_channels")
        .update({ is_active: !row.is_active })
        .eq("id", id);
    return showChannels(chat, message);
  }
  if (data.startsWith("delete:")) {
    await supabase
      .from("bk_channels")
      .delete()
      .eq("id", Number(data.split(":")[1]));
    return showChannels(chat, message);
  }
  if (data === "api_test") {
    const s = await settings();
    const apiKey = String(
      s.gemini_api_key || GEMINI_KEY_FALLBACK || s.api_key || "",
    );
    if (!apiKey)
      return edit(chat, message, "اول کلید Gemini را ثبت کن.", markup([back]));
    await edit(chat, message, "🧪 در حال تست اتصال Gemini…", markup([back]));
    try {
      const model = String(s.gemini_model || "gemini-3.5-flash-lite");
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          signal: AbortSignal.timeout(12000),
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
          },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: "Return a JSON object with one boolean field named connected, set to true.",
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: 0,
              maxOutputTokens: 40,
              responseMimeType: "application/json",
            },
          }),
        },
      );
      const payload = await response.json().catch(() => ({}));
      const output =
        payload?.candidates?.[0]?.content?.parts
          ?.map((part: any) => part.text ?? "")
          .join("") ?? "";
      const usage = payload?.usageMetadata?.totalTokenCount;
      return edit(
        chat,
        message,
        response.ok
          ? `✅ اتصال Gemini برقرار است.\nمدل: <code>${esc(model)}</code>${usage ? `\nتوکن این تست: ${usage}` : ""}\nپاسخ: <code>${esc(output.slice(0, 250))}</code>`
          : `❌ Gemini پاسخ خطا داد (<code>${response.status}</code>):\n<code>${esc(payload?.error?.message ?? "خطای نامشخص")}</code>`,
        markup([back]),
      );
    } catch (error) {
      return edit(
        chat,
        message,
        `❌ اتصال برقرار نشد: <code>${esc(error)}</code>`,
        markup([back]),
      );
    }
  }
  const prompts: Record<string, [string, string]> = {
    gemini_model: [
      "نام مدل Gemini را بفرست (پیش‌فرض: <code>gemini-3.5-flash-lite</code>).",
      "gemini_model",
    ],
    set_group: [
      "آیدی عددی گروه را بفرست (معمولاً با <code>-100</code> شروع می‌شود):",
      "target_group_id",
    ],
    kw_closure: ["کلمات تعطیلی را با ویرگول جدا کن:", "closure_keywords"],
    kw_province: ["استان‌ها را با ویرگول جدا کن:", "province_keywords"],
    kw_school: ["کلمات مدارس را با ویرگول جدا کن:", "school_keywords"],
  };
  if (prompts[data]) {
    const [text, step] = prompts[data];
    await setState(step);
    return edit(chat, message, text, markup([[button("لغو", "cancel")]]));
  }
  if (data === "test_send") {
    const s = await settings();
    if (!s.target_group_id)
      return send(chat, "اول آیدی گروه مقصد را از بخش تنظیمات ثبت کن.");
    const result = await tg("sendMessage", {
      chat_id: s.target_group_id,
      text: "🧪 پیام آزمایشی Botkhabar",
      parse_mode: "HTML",
    });
    if (result.ok)
      await tg("pinChatMessage", {
        chat_id: s.target_group_id,
        message_id: result.result.message_id,
        disable_notification: false,
      });
    return edit(
      chat,
      message,
      result.ok
        ? "✅ پیام تست ارسال و پین شد."
        : `❌ ارسال نشد: ${esc(result.description)}`,
      markup([back]),
    );
  }
  if (data === "test_run") {
    const result = await fetch(`${SUPABASE_URL}/functions/v1/check-closures`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    const r = await result.json().catch(() => ({}));
    const text = r.ok
      ? `✅ انجام شد؛ پیام‌های جدید: ${r.checked ?? 0}، درخواست Gemini: ${r.gemini_calls ?? 0}، مصرف ۲۴ساعته: ${r.gemini_calls_last_24h ?? 0}/50، ارسال‌شده: ${r.announced ?? 0}`
      : `⚠️ بررسی اجرا شد اما آماده نیست: ${esc(r.error ?? result.status)}`;
    return edit(chat, message, text, markup([back]));
  }
}

async function message(msg: any, updateId?: number) {
  const chat = msg.chat?.id;
  if (!chat || msg.chat?.type !== "private") return;
  const text = String(msg.text ?? "");
  if (text.startsWith("/")) {
    await clearState();
    if (
      ["/start", "/panel", "/help"].includes(text.split(/\s/)[0].toLowerCase())
    )
      return showHome(chat);
  }
  const step = await getState();
  await logEvent({
    eventType: "admin_message_received",
    updateId,
    summary: "پیام مدیریتی دریافت شد؛ متن پیام ثبت نشده است.",
    details: { step: step ?? "idle", is_command: text.startsWith("/") },
  });
  if (!step) return showHome(chat);
  if (step === "gemini_api_key") {
    await clearState();
    await tg("deleteMessage", { chat_id: chat, message_id: msg.message_id });
    await send(
      chat,
      "برای امنیت، کلید Gemini در این چت ذخیره نمی‌شود. آن را فقط در Supabase Secrets با نام GEMINI_API_KEY ثبت کن.",
    );
    return showApi(chat);
  }
  const value = text.trim();
  if (!value) return send(chat, "لطفاً یک مقدار معتبر بفرست یا /start را بزن.");
  if (step === "gemini_model" && !/^[A-Za-z0-9._-]{2,80}$/.test(value)) {
    return send(chat, "نام مدل معتبر نیست؛ مثل gemini-3.5-flash-lite بفرست.");
  }
  if (step === "channel") {
    const username = value
      .replace(/^https?:\/\/(t\.me\/|telegram\.me\/)/i, "")
      .replace(/^@/, "")
      .replace(/\/.*$/, "")
      .trim();
    const { error } = await supabase
      .from("bk_channels")
      .insert({ username, title: username });
    await clearState();
    await logEvent({
      eventType: error ? "channel_add_failed" : "channel_added",
      level: error ? "error" : "info",
      updateId,
      summary: error ? "افزودن کانال ناموفق بود." : "کانال جدید اضافه شد.",
      details: { error_code: error?.code ?? null },
    });
    if (error) await send(chat, `⚠️ ذخیره نشد: ${esc(error.message)}`);
    else
      await send(
        chat,
        `✅ کانال @${esc(username)} اضافه شد. بررسی بعدی فقط مبنا را ثبت می‌کند.`,
      );
    return showChannels(chat);
  }
  const listSteps = new Set([
    "closure_keywords",
    "province_keywords",
    "school_keywords",
  ]);
  await save(
    step,
    listSteps.has(step)
      ? value
          .split(/[،,;\n]+/)
          .map((x) => x.trim())
          .filter(Boolean)
      : value,
  );
  await logEvent({
    eventType: "setting_updated",
    updateId,
    summary: "تنظیمات ربات به‌روزرسانی شد؛ مقدار در لاگ ذخیره نشده است.",
    details: { setting: step },
  });
  await clearState();
  await send(chat, "✅ ذخیره شد.");
  if (step === "gemini_model") return showApi(chat);
  if (step === "target_group_id") return showGroup(chat);
  return showKeywords(chat);
}

Deno.serve(async (req) => {
  try {
    if (
      WEBHOOK_SECRET &&
      req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET
    ) {
      await logEvent({
        eventType: "webhook_auth_rejected",
        level: "warn",
        summary: "درخواست webhook با secret نامعتبر رد شد.",
      });
      return new Response("forbidden", { status: 403 });
    }
    const update = await req.json().catch(() => null);
    if (!update) {
      await logEvent({
        eventType: "webhook_invalid_payload",
        level: "warn",
        summary: "بدنه webhook معتبر نبود.",
      });
      return new Response("ok");
    }
    const updateId = Number.isSafeInteger(update.update_id)
      ? update.update_id
      : null;
    const updateType = update.callback_query
      ? "callback_query"
      : update.message
        ? "message"
        : "other";
    await logEvent({
      eventType: "webhook_update_received",
      updateId,
      summary: "به‌روزرسانی تلگرام دریافت شد.",
      details: { update_type: updateType },
    });
    if (update.callback_query) {
      if (update.callback_query.from?.id !== OWNER_ID) {
        await logEvent({
          eventType: "unauthorized_admin_action",
          level: "warn",
          updateId,
          summary: "درخواست پنل از کاربر غیرمجاز رد شد.",
          details: { update_type: updateType },
        });
        await answer(update.callback_query.id, "⛔ دسترسی ندارید");
      } else await callback(update.callback_query, updateId ?? undefined);
    } else if (update.message) {
      if (update.message.from?.id === OWNER_ID)
        await message(update.message, updateId ?? undefined);
      else if (String(update.message.text ?? "").startsWith("/start")) {
        await logEvent({
          eventType: "unauthorized_admin_action",
          level: "warn",
          updateId,
          summary: "فرمان شروع پنل از کاربر غیرمجاز رد شد.",
          details: { update_type: updateType },
        });
        await send(update.message.chat.id, "⛔ این پنل خصوصی است.");
      }
    }
    return new Response("ok");
  } catch (error) {
    await logEvent({
      eventType: "webhook_failed",
      level: "error",
      summary: "پردازش webhook با خطا مواجه شد.",
      details: { error_name: error instanceof Error ? error.name : "unknown" },
    });
    console.error(
      "webhook error",
      error instanceof Error ? error.name : "unknown",
    );
    return new Response("ok");
  }
});
