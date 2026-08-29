// llms.txt hygiene (check 397): remove lines that leak staging/internal/admin
// URLs from an existing llms.txt. When the file is missing, offer an OPTIONAL
// action that writes a minimal llms.txt (the user selects it explicitly).

function originOf(audit) {
  try {
    const u = new URL(audit && audit.url);
    if (u.protocol === 'http:') u.protocol = 'https:';
    return u.origin;
  } catch {
    return 'https://example.com';
  }
}

function pickDocroot(stack) {
  if (stack && stack.cms === 'wordpress' && stack.wpPath) return stack.wpPath;
  return (stack && stack.docroots && stack.docroots[0] && stack.docroots[0].path) || '/var/www/html';
}

// staging/dev/test hosts, localhost, admin/login/internal/private paths
export const LEAK_RE = /(\bstaging\b|staging\.|\bdev\.|\btest\.|\bbeta\.|\.local\b|localhost|127\.0\.0\.1|\/wp-admin\b|\/wp-login\b|\/admin\b|\/administrator\b|\/login\b|\/logout\b|\/internal\b|\/private\b|\/intranet\b|\/cgi-bin\b|\/phpmyadmin\b)/i;

export function stripLeakedLines(content) {
  const kept = [];
  const removed = [];
  for (const line of String(content).split(/\r?\n/)) {
    if (LEAK_RE.test(line)) removed.push(line);
    else kept.push(line);
  }
  let text = kept.join('\n').replace(/\n{3,}/g, '\n\n');
  if (!text.endsWith('\n')) text += '\n';
  return { text, removed };
}

function minimalLlmsTxt(origin) {
  let host = 'example.com';
  try { host = new URL(origin).host; } catch { /* keep default */ }
  return `# ${host}

> Key public pages of ${host} for AI assistants. See https://llmstxt.org/ for the format.

## Pages

- [Home](${origin}/): main entry point and overview
`;
}

export default {
  id: 'llms',
  title: 'llms.txt hygiene',
  handles: [397],

  async plan({ findings, stack, session, audit }) {
    const checkIds = [...new Set((findings || []).map((f) => f.id))];
    const origin = originOf(audit);
    const docroot = pickDocroot(stack);
    const file = `${docroot}/llms.txt`;

    let current = null;
    try { current = await session.readFile(file); } catch { current = null; }

    if (current != null) {
      const { text, removed } = stripLeakedLines(current);
      if (!removed.length) {
        return (findings || []).map((f) => ({
          skipped: true,
          checkId: f.id,
          reason: 'llms.txt exists but no staging/internal/admin URLs matched the leak patterns — review the flagged lines from the audit manually',
        }));
      }
      return [{
        actionId: 'strip-leaks',
        checkIds: checkIds.length ? checkIds : [397],
        description: `Remove ${removed.length} line(s) leaking staging/internal/admin URLs from ${file}: ${removed.map((l) => l.trim()).join(' | ').slice(0, 300)}`,
        risk: 'low',
        file,
        newContent: text,
        preview: { file, before: current, after: text },
      }];
    }

    // Optional: create a minimal llms.txt (user opts in by selecting the action)
    const after = minimalLlmsTxt(origin);
    return [{
      actionId: 'write-minimal',
      checkIds: checkIds.length ? checkIds : [397],
      description: `(optional) ${file} does not exist — write a minimal llms.txt listing only the homepage. Select this action only if you want an llms.txt; extend it with your key public pages afterwards.`,
      risk: 'low',
      file,
      newContent: after,
      preview: { file, before: '(file not present)', after },
    }];
  },

  async apply({ session, actions }) {
    const results = [];
    for (const action of actions || []) {
      try {
        if (!action.file || action.newContent == null) {
          results.push({ actionId: action.actionId, ok: false, output: 'action missing file/content', backupPath: null });
          continue;
        }
        const w = await session.writeFile(action.file, action.newContent, { backup: true });
        results.push({ actionId: action.actionId, ok: true, output: `wrote ${action.file}`, backupPath: (w && w.backupPath) || null });
      } catch (err) {
        results.push({ actionId: action.actionId, ok: false, output: String((err && err.message) || err), backupPath: null });
      }
    }
    return results;
  },
};
