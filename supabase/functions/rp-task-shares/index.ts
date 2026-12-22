import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.49.1";
import { S3Client, GetObjectCommand } from "npm:@aws-sdk/client-s3@3.750.0";
import { getSignedUrl } from "npm:@aws-sdk/s3-request-presigner@3.750.0";

const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};

function allowedOrigin(origin: string) {
  try {
    const url = new URL(origin);
    return url.protocol === "https:" && (
      url.hostname === "taskerapp-rp-test.vercel.app" ||
      url.hostname === "taskerapp-ten.vercel.app" ||
      (url.hostname.startsWith("taskerapp-") && url.hostname.endsWith(".vercel.app"))
    ) || url.hostname === "localhost" || url.hostname === "127.0.0.1";
  } catch {
    return false;
  }
}

function json(status: number, body: Record<string, unknown>, origin = "") {
  const allowed = allowedOrigin(origin);
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Access-Control-Allow-Origin": allowed ? origin : "https://taskerapp-rp-test.vercel.app",
      Vary: "Origin",
    },
  });
}

function hex(bytes: Uint8Array) {
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
}

async function hashToken(token: string) {
  const bytes = new TextEncoder().encode(token);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

function validToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{40,100}$/.test(value);
}

function validFilePath(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 1024) return false;
  const parts = value.split("/");
  return parts.length === 4 &&
    parts[0] === "rp-task-attachments" &&
    /^[0-9a-f-]{36}$/i.test(parts[1]) &&
    /^[0-9a-f-]{36}$/i.test(parts[2]) &&
    /^[A-Za-z0-9_.-]{1,180}$/.test(parts[3]);
}

function createB2Client() {
  const endpointRaw = Deno.env.get("B2_ENDPOINT")?.trim();
  const endpoint = endpointRaw ? (/^https?:\/\//i.test(endpointRaw) ? endpointRaw : `https://${endpointRaw}`) : "";
  const bucket = Deno.env.get("B2_BUCKET_NAME")?.trim();
  const keyId = Deno.env.get("B2_KEY_ID")?.trim();
  const applicationKey = Deno.env.get("B2_APPLICATION_KEY")?.trim();
  if (!endpoint || !bucket || !keyId || !applicationKey) {
    throw new Error("Backblaze B2 secrets are not fully configured.");
  }
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || !url.hostname.endsWith(".backblazeb2.com") || url.username || url.password) {
    throw new Error("B2_ENDPOINT must be a valid HTTPS Backblaze B2 S3 endpoint.");
  }
  const region = url.hostname.match(/^s3[.-]([a-z0-9-]+)\.backblazeb2\.com$/i)?.[1] || "us-east-1";
  return {
    bucket,
    client: new S3Client({
      region,
      endpoint: url.origin,
      forcePathStyle: true,
      credentials: { accessKeyId: keyId, secretAccessKey: applicationKey },
    }),
  };
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin") || "";
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: {
        ...corsHeaders,
        "Access-Control-Allow-Origin": allowedOrigin(origin) ? origin : "https://taskerapp-rp-test.vercel.app",
        Vary: "Origin",
      },
    });
  }
  if (req.method !== "POST") return json(405, { error: "Use POST." }, origin);

  try {
    const projectUrl = Deno.env.get("SUPABASE_URL");
    const secretsRaw = Deno.env.get("SUPABASE_SECRET_KEYS");
    const secrets = secretsRaw ? JSON.parse(secretsRaw) : {};
    const serviceKey = secrets.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || req.headers.get("apikey") || "";
    if (!projectUrl || !serviceKey || !anonKey) {
      return json(500, { error: "Supabase server credentials are not configured." }, origin);
    }
    const admin = createClient(projectUrl, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const action = String(body.action || "");

    const requireUser = async () => {
      const authorization = req.headers.get("Authorization") || "";
      const token = authorization.replace(/^Bearer\s+/i, "");
      if (!token || token === authorization) throw new Error("Sign in with your RPportal account first.");
      const { data, error } = await admin.auth.getUser(token);
      if (error || !data.user) throw new Error("Your RPportal session is invalid or expired. Sign in again.");
      const { data: profile, error: profileError } = await admin.from("profiles")
        .select("role,is_active,display_name")
        .eq("id", data.user.id).maybeSingle();
      if (profileError || !profile || profile.is_active !== true) {
        throw new Error("Your RPportal account is inactive or could not be verified.");
      }
      return { user: data.user, profile, token };
    };

    if (action === "create") {
      const { user, token } = await requireUser();
      const title = String(body.title || "Shared tasks").trim().slice(0, 120) || "Shared tasks";
      const taskIds = Array.from(new Set((Array.isArray(body.taskIds) ? body.taskIds : [])
        .filter((value: unknown) => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value))));
      if (!taskIds.length || taskIds.length > 100) {
        return json(400, { error: "Choose between 1 and 100 tasks to share." }, origin);
      }
      const userClient = createClient(projectUrl, anonKey, {
        auth: { persistSession: false, autoRefreshToken: false },
        global: { headers: { Authorization: `Bearer ${token}` } },
      });
      const { data: visibleTasks, error: taskError } = await userClient.from("rp_tasks")
        .select("id").in("id", taskIds);
      if (taskError) return json(403, { error: "Could not verify access to the selected RPTask records." }, origin);
      if ((visibleTasks || []).length !== taskIds.length) {
        return json(403, { error: "One or more selected tasks are outside your RPportal access." }, origin);
      }

      const random = new Uint8Array(32);
      crypto.getRandomValues(random);
      const shareToken = btoa(String.fromCharCode(...random)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
      const tokenHash = await hashToken(shareToken);
      const days = body.expiresDays === null ? null : Number(body.expiresDays || 30);
      if (days !== null && (!Number.isInteger(days) || days < 1 || days > 365)) {
        return json(400, { error: "Share expiry must be between 1 and 365 days, or set to never." }, origin);
      }
      const expiresAt = days === null ? null : new Date(Date.now() + days * 86400000).toISOString();
      const { data: share, error: insertError } = await admin.from("rp_task_shares")
        .insert({
          owner_user_id: user.id,
          title,
          token_hash: tokenHash,
          task_ids: taskIds,
          expires_at: expiresAt,
        })
        .select("id,title,task_ids,created_at,expires_at,revoked_at")
        .single();
      if (insertError || !share) {
        console.error("[rp-task-shares] create failed", insertError);
        return json(500, { error: "Could not create the share link." }, origin);
      }
      return json(200, { success: true, share, token: shareToken }, origin);
    }

    if (action === "list") {
      const { user } = await requireUser();
      const { data, error } = await admin.from("rp_task_shares")
        .select("id,title,task_ids,created_at,expires_at,revoked_at")
        .eq("owner_user_id", user.id)
        .order("created_at", { ascending: false });
      if (error) return json(500, { error: "Could not load your share links." }, origin);
      return json(200, { shares: data || [] }, origin);
    }

    if (action === "revoke") {
      const { user } = await requireUser();
      const shareId = String(body.shareId || "");
      if (!/^[0-9a-f-]{36}$/i.test(shareId)) return json(400, { error: "Invalid share link." }, origin);
      const { data, error } = await admin.from("rp_task_shares")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", shareId).eq("owner_user_id", user.id).is("revoked_at", null)
        .select("id").maybeSingle();
      if (error) return json(500, { error: "Could not revoke this share link." }, origin);
      if (!data) return json(404, { error: "Share link was not found or is already revoked." }, origin);
      return json(200, { success: true }, origin);
    }

    if (action === "view" || action === "file") {
      const rawToken = body.token;
      if (!validToken(rawToken)) return json(400, { error: "This share link is invalid." }, origin);
      const tokenHash = await hashToken(rawToken);
      const { data: share, error: shareError } = await admin.from("rp_task_shares")
        .select("id,title,task_ids,expires_at,revoked_at")
        .eq("token_hash", tokenHash).maybeSingle();
      if (shareError || !share || share.revoked_at || (share.expires_at && new Date(share.expires_at).getTime() <= Date.now())) {
        return json(404, { error: "This share link is no longer available." }, origin);
      }
      const ids = Array.isArray(share.task_ids) ? share.task_ids : [];
      if (action === "view") {
        const [{ data: tasks, error: tasksError }, { data: updates, error: updatesError }] = await Promise.all([
          admin.from("rp_tasks").select("id,title,description,status,priority,due_date,assigned_to_name,created_by_name,created_at,updated_at,completed_at")
            .in("id", ids).order("due_date", { ascending: true, nullsFirst: false }).order("created_at", { ascending: false }),
          admin.from("rp_task_progress_updates").select("id,task_id,task_title,author_name,update_date,comment,attachments,edited_at,created_at")
            .in("task_id", ids).order("update_date", { ascending: false }).order("created_at", { ascending: false }).limit(500),
        ]);
        if (tasksError || updatesError) {
          console.error("[rp-task-shares] view failed", tasksError, updatesError);
          return json(500, { error: "Could not load the shared task page." }, origin);
        }
        return json(200, { title: share.title, expiresAt: share.expires_at, tasks: tasks || [], updates: updates || [] }, origin);
      }

      const path = body.path;
      if (!validFilePath(path)) return json(400, { error: "Invalid shared attachment." }, origin);
      const [{ data: task }, { data: progress }] = await Promise.all([
        admin.from("rp_tasks").select("id").in("id", ids).eq("id", path.split("/")[1]).maybeSingle(),
        admin.from("rp_task_progress_updates").select("id,task_id,attachments").in("task_id", ids),
      ]);
      const inShare = Boolean(task) && (progress || []).some((entry: any) =>
        entry.task_id === path.split("/")[1] &&
        Array.isArray(entry.attachments) &&
        entry.attachments.some((attachment: any) => attachment?.path === path)
      );
      if (!inShare) return json(404, { error: "This attachment is not included in the shared page." }, origin);

      const { bucket, client } = createB2Client();
      const attachmentRows = (progress || []).flatMap((entry: any) => Array.isArray(entry.attachments) ? entry.attachments : []);
      const attachment = attachmentRows.find((item: any) => item?.path === path);
      const fileName = String(attachment?.file_name || path.split("/").pop()).replace(/[\r\n"\\]/g, "_").slice(0, 180);
      const isImage = String(attachment?.content_type || "").startsWith("image/");
      const command = new GetObjectCommand({
        Bucket: bucket,
        Key: path,
        ResponseContentDisposition: `${isImage ? "inline" : "attachment"}; filename="${fileName || "file"}"`,
      });
      const signedUrl = await getSignedUrl(client, command, { expiresIn: 600 });
      return json(200, { signedUrl, fileName, contentType: attachment?.content_type || "application/octet-stream" }, origin);
    }

    return json(400, { error: "Unsupported action." }, origin);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected share-service error.";
    const status = message.startsWith("Sign in") || message.includes("session is invalid") ? 401 : 403;
    return json(status, { error: message }, req.headers.get("origin") || "");
  }
});
