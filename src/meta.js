const { db, now, audit } = require("./db");
const { encrypt, decrypt } = require("./auth");

function metaConfigured() {
  return Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET);
}

function connectedPage() {
  const row = db.prepare("SELECT id, name, connected_at, token_encrypted FROM page_connection LIMIT 1").get();
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    connectedAt: row.connected_at,
    token: decrypt(row.token_encrypted),
  };
}

function publicPage() {
  const page = connectedPage();
  if (!page) return null;
  return { id: page.id, name: page.name, connectedAt: page.connectedAt };
}

function connectUrl(state) {
  const redirect = process.env.META_REDIRECT_URI || `${process.env.PUBLIC_BASE_URL || ""}/api/meta/callback`;
  const params = new URLSearchParams({
    client_id: process.env.META_APP_ID,
    redirect_uri: redirect,
    state,
    response_type: "code",
    scope: "pages_show_list,pages_manage_posts,pages_read_engagement,pages_manage_metadata",
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${params}`;
}

async function exchangeCode(code) {
  const redirect = process.env.META_REDIRECT_URI || `${process.env.PUBLIC_BASE_URL || ""}/api/meta/callback`;
  const tokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
  tokenUrl.searchParams.set("client_id", process.env.META_APP_ID);
  tokenUrl.searchParams.set("client_secret", process.env.META_APP_SECRET);
  tokenUrl.searchParams.set("redirect_uri", redirect);
  tokenUrl.searchParams.set("code", code);
  const tokenRes = await fetch(tokenUrl);
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    const err = new Error(tokenData.error?.message || "Facebook did not return an access token.");
    err.status = 400;
    throw err;
  }
  const pagesRes = await fetch(
    `https://graph.facebook.com/v21.0/me/accounts?access_token=${encodeURIComponent(tokenData.access_token)}`
  );
  const pages = await pagesRes.json();
  const page = pages.data?.[0];
  if (!page) {
    const err = new Error("No Facebook Page was returned for this user.");
    err.status = 400;
    throw err;
  }
  db.exec("DELETE FROM page_connection");
  db.prepare("INSERT INTO page_connection (id, name, token_encrypted, connected_at) VALUES (?, ?, ?, ?)").run(
    String(page.id),
    page.name,
    encrypt(page.access_token),
    now()
  );
  audit("facebook_connected", { pageId: page.id, name: page.name });
  return { id: page.id, name: page.name };
}

async function publishToFacebook({ message, link, mediaUrl }) {
  const page = connectedPage();
  if (!page) {
    const err = new Error("Connect a Facebook Page first.");
    err.status = 400;
    throw err;
  }
  const endpoint = mediaUrl
    ? `https://graph.facebook.com/v21.0/${page.id}/photos`
    : `https://graph.facebook.com/v21.0/${page.id}/feed`;
  const body = new URLSearchParams({ access_token: page.token, message: message || "" });
  if (mediaUrl) {
    const absolute = mediaUrl.startsWith("http")
      ? mediaUrl
      : `${process.env.PUBLIC_BASE_URL || ""}${mediaUrl}`;
    body.set("url", absolute);
    body.set("caption", message || "");
  } else if (link) {
    body.set("link", link);
  }
  const res = await fetch(endpoint, { method: "POST", body });
  const data = await res.json();
  if (!res.ok || data.error) {
    const err = new Error(data.error?.message || "Facebook rejected the publish request.");
    err.status = 502;
    throw err;
  }
  return data.id || data.post_id;
}

async function commentOnPost(facebookPostId, message) {
  if (!facebookPostId || !message) return;
  const page = connectedPage();
  if (!page) return;
  await fetch(`https://graph.facebook.com/v21.0/${facebookPostId}/comments`, {
    method: "POST",
    body: new URLSearchParams({ access_token: page.token, message }),
  });
}

module.exports = { metaConfigured, publicPage, connectedPage, connectUrl, exchangeCode, publishToFacebook, commentOnPost };
