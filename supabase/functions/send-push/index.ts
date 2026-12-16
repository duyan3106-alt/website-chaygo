// Supabase Edge Function: send-push
// Gửi Web Push Banner thật (APNs iPhone / FCM Android / Desktop) tới đúng các Admin được chỉ định,
// hoạt động ngay cả khi điện thoại khóa màn hình hoặc đã thoát hẳn ứng dụng CHAYGO.ORDER.

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
    const vapidPrivateKey = Deno.env.get("VAPID_PRIVATE_KEY") || "";
    const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:duyan3112@gmail.com";

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse({ error: "Missing Supabase service environment variables." }, 500);
    }
    if (!vapidPublicKey || !vapidPrivateKey) {
      return jsonResponse(
        { error: "Chưa cấu hình VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY trong Supabase Secrets." },
        500
      );
    }

    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return jsonResponse({ error: "Thiếu token xác thực." }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: userRes, error: userErr } = await adminClient.auth.getUser(token);
    const callerEmail = String(userRes?.user?.email || "").toLowerCase();
    if (userErr || !callerEmail) {
      return jsonResponse({ error: "Phiên đăng nhập không hợp lệ." }, 401);
    }

    const { data: admRow } = await adminClient
      .from("admin_users")
      .select("id, is_active")
      .eq("email", callerEmail)
      .maybeSingle();

    if (!admRow || !admRow.is_active) {
      return jsonResponse({ error: "Chỉ 3 quản trị viên đang hoạt động mới có quyền gửi thông báo." }, 403);
    }

    const input = await req.json().catch(() => ({}));
    const recipientIds: number[] = Array.isArray(input.recipientIds)
      ? [...new Set(input.recipientIds.map((x: unknown) => Number(x)).filter((n: number) => n > 0))]
      : [];

    if (!recipientIds.length) {
      return jsonResponse({ ok: true, sent: 0, failed: 0, removed: 0, totalTargets: 0 });
    }

    const { data: subs, error: subErr } = await adminClient
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth, admin_id")
      .in("admin_id", recipientIds);

    if (subErr) {
      return jsonResponse({ error: subErr.message || "Không đọc được danh sách thiết bị." }, 500);
    }

    const targets = Array.isArray(subs) ? subs : [];
    if (!targets.length) {
      return jsonResponse({ ok: true, sent: 0, failed: 0, removed: 0, totalTargets: 0 });
    }

    webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

    const payload = JSON.stringify({
      id: String(input.notifId || `push-${Date.now()}`),
      title: String(input.title || "CHAYGO.ORDER"),
      body: String(input.body || "Bạn có thông báo mới"),
      route: String(input.route || "tong-quan"),
      refId: String(input.refId || ""),
    });

    let sent = 0;
    let failed = 0;
    const staleEndpoints: string[] = [];

    await Promise.all(
      targets.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            payload,
            { TTL: 86400, urgency: "high" }
          );
          sent++;
        } catch (err: any) {
          failed++;
          const code = Number(err?.statusCode || 0);
          if (code === 404 || code === 410) {
            staleEndpoints.push(sub.endpoint);
          }
        }
      })
    );

    if (staleEndpoints.length) {
      await adminClient.from("push_subscriptions").delete().in("endpoint", staleEndpoints);
    }

    return jsonResponse({
      ok: true,
      sent,
      failed,
      removed: staleEndpoints.length,
      totalTargets: targets.length,
    });
  } catch (err: any) {
    return jsonResponse({ error: err?.message || "Lỗi gửi Web Push." }, 500);
  }
});
