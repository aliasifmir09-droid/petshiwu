#!/usr/bin/env node
/**
 * LinkedIn publisher for Asif Ali personal profile.
 * Text posts + video posts. Video PUT is bare (no auth header).
 */
import { readFileSync } from "fs";
import { basename } from "path";

const API = "https://api.linkedin.com/v2";

function headers(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    "X-Restli-Protocol-Version": "2.0.0",
    "Content-Type": "application/json",
    ...extra,
  };
}

export function loadLinkedInEnv(envPath = ".env.linkedin") {
  const raw = readFileSync(envPath, "utf8");
  const env = {};
  for (const line of raw.split("\n")) {
    if (!line || line.trim().startsWith("#") || !line.includes("=")) continue;
    const i = line.indexOf("=");
    env[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  const token = env.LINKEDIN_ACCESS_TOKEN || process.env.LINKEDIN_ACCESS_TOKEN;
  const person = env.LINKEDIN_PERSON_URN || process.env.LINKEDIN_PERSON_URN || "urn:li:person:EESgdbjEdM";
  if (!token) throw new Error("Missing LINKEDIN_ACCESS_TOKEN");
  return { token, person };
}

export async function whoami(token) {
  const r = await fetch("https://api.linkedin.com/v2/userinfo", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`userinfo ${r.status}: ${text}`);
  return JSON.parse(text);
}

export async function publishTextPost({ token, person, text }) {
  const body = {
    author: person,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text },
        shareMediaCategory: "NONE",
      },
    },
    visibility: {
      "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
    },
  };
  const r = await fetch(`${API}/ugcPosts`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) throw new Error(`ugcPosts text ${r.status}: ${raw}`);
  const id = r.headers.get("x-restli-id") || (raw ? JSON.parse(raw).id : null);
  return { ok: true, type: "text", id, raw: raw || null };
}

async function registerVideoUpload({ token, person }) {
  const body = {
    registerUploadRequest: {
      owner: person,
      recipes: ["urn:li:digitalmediaRecipe:feedshare-video"],
      serviceRelationships: [
        {
          relationshipType: "OWNER",
          identifier: "urn:li:userGeneratedContent",
        },
      ],
    },
  };
  const r = await fetch(`${API}/assets?action=registerUpload`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) throw new Error(`registerUpload ${r.status}: ${raw}`);
  const data = JSON.parse(raw);
  const uploadMechanism =
    data.value?.uploadMechanism?.["com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest"];
  const uploadUrl = uploadMechanism?.uploadUrl;
  const asset = data.value?.asset;
  if (!uploadUrl || !asset) throw new Error(`registerUpload missing url/asset: ${raw}`);
  return { uploadUrl, asset };
}

async function putVideoBare(uploadUrl, filePath) {
  const buf = readFileSync(filePath);
  // CRITICAL: bare PUT — no Authorization header (auth here 400s and can orphan empty posts)
  const r = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(buf.length),
    },
    body: buf,
  });
  const raw = await r.text();
  if (!r.ok) throw new Error(`video PUT ${r.status}: ${raw.slice(0, 400)}`);
  return { ok: true, bytes: buf.length };
}

async function waitAssetAvailable({ token, asset, timeoutMs = 180000 }) {
  // LinkedIn expects the naked asset id in the path, not the full URN.
  const assetId = String(asset).includes(":") ? String(asset).split(":").pop() : String(asset);
  const start = Date.now();
  let last = "";
  while (Date.now() - start < timeoutMs) {
    const r = await fetch(`${API}/assets/${assetId}`, { headers: headers(token) });
    const raw = await r.text();
    last = raw;
    if (!r.ok) {
      // Fallback: encoded full URN (some tenants)
      const r2 = await fetch(`${API}/assets/${encodeURIComponent(asset)}`, { headers: headers(token) });
      const raw2 = await r2.text();
      last = raw2;
      if (!r2.ok) {
        // Processing lag — keep waiting on 400/404 early after PUT
        if (r.status === 400 || r.status === 404 || r2.status === 400 || r2.status === 404) {
          await new Promise((res) => setTimeout(res, 5000));
          continue;
        }
        throw new Error(`assets get ${r.status}/${r2.status}: ${raw} | ${raw2}`);
      }
      const data2 = JSON.parse(raw2);
      const status2 = data2.recipes?.[0]?.status || data2.status;
      if (status2 === "AVAILABLE") return data2;
      if (status2 === "FAILED" || status2 === "CLIENT_ERROR") throw new Error(`asset failed: ${raw2.slice(0, 500)}`);
    } else {
      const data = JSON.parse(raw);
      const status = data.recipes?.[0]?.status || data.status;
      if (status === "AVAILABLE") return data;
      if (status === "FAILED" || status === "CLIENT_ERROR") {
        throw new Error(`asset failed: ${raw.slice(0, 500)}`);
      }
    }
    await new Promise((res) => setTimeout(res, 4000));
  }
  throw new Error(`asset not AVAILABLE within ${timeoutMs}ms: ${asset} last=${last.slice(0, 300)}`);
}

export async function publishVideoPost({ token, person, text, filePath, title }) {
  const { uploadUrl, asset } = await registerVideoUpload({ token, person });
  await putVideoBare(uploadUrl, filePath);
  await waitAssetAvailable({ token, asset });

  const body = {
    author: person,
    lifecycleState: "PUBLISHED",
    specificContent: {
      "com.linkedin.ugc.ShareContent": {
        shareCommentary: { text },
        shareMediaCategory: "VIDEO",
        media: [
          {
            status: "READY",
            description: { text: title || basename(filePath) },
            media: asset,
            title: { text: title || "Market Take" },
          },
        ],
      },
    },
    visibility: {
      "com.linkedin.ugc.MemberNetworkVisibility": "PUBLIC",
    },
  };
  const r = await fetch(`${API}/ugcPosts`, {
    method: "POST",
    headers: headers(token),
    body: JSON.stringify(body),
  });
  const raw = await r.text();
  if (!r.ok) throw new Error(`ugcPosts video ${r.status}: ${raw}`);
  const id = r.headers.get("x-restli-id") || (raw ? JSON.parse(raw).id : null);
  return { ok: true, type: "video", id, asset, raw: raw || null };
}
