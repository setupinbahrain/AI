const { db, now, getSetting, audit } = require("./db");
const { commentOnPost, publishToFacebook, publicPage } = require("./meta");

function allowLocalPublish() {
  return process.env.ALLOW_LOCAL_PUBLISH === "1" || process.env.ALLOW_LOCAL_PUBLISH === "true";
}

async function publishPost(id) {
  const post = db.prepare("SELECT * FROM posts WHERE id = ?").get(id);
  if (!post) {
    const err = new Error("Post not found.");
    err.status = 404;
    throw err;
  }
  if (getSetting("publishingPaused", false)) {
    const err = new Error("Publishing is paused.");
    err.status = 409;
    throw err;
  }
  db.prepare(
    "UPDATE posts SET status = ?, publishing_started_at = ?, attempts = attempts + 1, error = NULL WHERE id = ?"
  ).run("publishing", now(), id);
  audit("publish_started", { id });

  try {
    let facebookId;
    if (publicPage()) {
      facebookId = await publishToFacebook({
        message: post.message,
        link: post.link,
        mediaUrl: post.media_url,
      });
      if (post.first_comment) await commentOnPost(facebookId, post.first_comment);
    } else if (allowLocalPublish()) {
      facebookId = `local_${id}`;
    } else {
      throw new Error("Connect a Facebook Page first.");
    }
    db.prepare(
      "UPDATE posts SET status = ?, published_at = ?, facebook_post_id = ?, error = NULL WHERE id = ?"
    ).run("published", now(), facebookId, id);
    audit("published", { id, facebookPostId: facebookId });
    return db.prepare("SELECT * FROM posts WHERE id = ?").get(id);
  } catch (error) {
    db.prepare("UPDATE posts SET status = ?, error = ? WHERE id = ?").run("failed", error.message, id);
    audit("publish_failed", { id, error: error.message });
    throw error;
  }
}

async function tick() {
  if (getSetting("publishingPaused", false)) return;
  const due = db
    .prepare(
      "SELECT id FROM posts WHERE status = ? AND scheduled_for IS NOT NULL AND scheduled_for <= ? ORDER BY scheduled_for ASC LIMIT 5"
    )
    .all("scheduled", now());
  for (const row of due) {
    try {
      await publishPost(row.id);
    } catch {
      // recorded on the post
    }
  }
}

module.exports = { publishPost, tick };
