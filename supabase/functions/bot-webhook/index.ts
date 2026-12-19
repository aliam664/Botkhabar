import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BOT_TOKEN = Deno.env.get("BOT_TOKEN") ?? "";
const OWNER_ID = Number(Deno.env.get("OWNER_ID") ?? "7999822666");
const WEBHOOK_SECRET = Deno.env.get("WEBHOOK_SECRET") ?? "";
const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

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
  const configured = Boolean(s.gemini_api_key || s.api_key);
  const model = s.gemini_model || "gemini-2.5-flash";
  const text = `✨ <b>راستی‌آزمایی هوشمند Gemini</b>\n\nکلید API: ${configured ? "تنظیم شده ✅" : "تنظیم نشده"}\nمدل: <code>${esc(model)}</code>\n\nفقط خبرهای منطبق با کلمات اولیه برای بررسی به Gemini فرستاده می‌شوند؛ هر متن تا ۲۴ ساعت کش می‌شود. سقف مصرف: ۳ درخواست در هر اجرا و ۵۰ درخواست در ۲۴ ساعت.`;
  const kb = markup([
    [button("🔑 ثبت/تغییر کلید Gemini", "gemini_key")],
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
  const [channels, messages, announcements] = await Promise.all([
    supabase.from("bk_channels").select("id", { count: "exact", head: true }),
    supabase
      .from("bk_processed_messages")
      .select("id", { count: "exact", head: true }),
    supabase
      .from("bk_announcements")
      .select("id", { count: "exact", head: true }),
  ]);
  const text = `📊 <b>وضعیت</b>\n\nکانال‌ها: ${channels.count ?? 0}\nپیام‌های بررسی‌شده: ${messages.count ?? 0}\nاطلاعیه‌ها: ${announcements.count ?? 0}\nبررسی خودکار: هر دقیقه`;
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

async function callback(cb: any) {
  const chat = cb.message?.chat?.id;
  const message = cb.message?.message_id;
  const data = String(cb.data ?? "");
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
    const apiKey = String(s.gemini_api_key || s.api_key || "");
    if (!apiKey)
      return edit(chat, message, "اول کلید Gemini را ثبت کن.", markup([back]));
    await edit(chat, message, "🧪 در حال تست اتصال Gemini…", markup([back]));
    try {
      const model = String(s.gemini_model || "gemini-2.5-flash");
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
    gemini_key: [
      "کلید API هوش مصنوعی Gemini را بفرست. پیام حاوی کلید پس از ذخیره حذف می‌شود.",
      "gemini_api_key",
    ],
    gemini_model: [
      "نام مدل Gemini را بفرست (پیش‌فرض کم‌هزینه و سریع: <code>gemini-2.5-flash</code>).",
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

async function message(msg: any) {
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
  if (!step) return showHome(chat);
  const value = text.trim();
  if (!value) return send(chat, "لطفاً یک مقدار معتبر بفرست یا /start را بزن.");
  if (step === "gemini_model" && !/^[A-Za-z0-9._-]{2,80}$/.test(value)) {
    return send(chat, "نام مدل معتبر نیست؛ مثل gemini-2.5-flash بفرست.");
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
  await clearState();
  if (step === "gemini_api_key")
    await tg("deleteMessage", { chat_id: chat, message_id: msg.message_id });
  await send(
    chat,
    step === "gemini_api_key"
      ? "✅ کلید Gemini ذخیره شد؛ پیام حاوی کلید برای امنیت حذف شد."
      : "✅ ذخیره شد.",
  );
  if (step === "gemini_api_key" || step === "gemini_model")
    return showApi(chat);
  if (step === "target_group_id") return showGroup(chat);
  return showKeywords(chat);
}

Deno.serve(async (req) => {
  try {
    if (
      WEBHOOK_SECRET &&
      req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET
    )
      return new Response("forbidden", { status: 403 });
    const update = await req.json().catch(() => null);
    if (!update) return new Response("ok");
    if (update.callback_query) {
      if (update.callback_query.from?.id !== OWNER_ID)
        await answer(update.callback_query.id, "⛔ دسترسی ندارید");
      else await callback(update.callback_query);
    } else if (update.message) {
      if (update.message.from?.id === OWNER_ID) await message(update.message);
      else if (String(update.message.text ?? "").startsWith("/start"))
        await send(update.message.chat.id, "⛔ این پنل خصوصی است.");
    }
    return new Response("ok");
  } catch (error) {
    console.error("webhook error", error);
    return new Response("ok");
  }
});
