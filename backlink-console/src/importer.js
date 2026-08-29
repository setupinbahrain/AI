import { db } from './db.js';

/**
 * Import backlinks from pasted text. Accepts:
 *  - Google Search Console "Links → Top linking pages" CSV export
 *    (one URL per row, optionally with count columns)
 *  - a plain newline-separated list of URLs
 *  - simple CSV lines of "source_url,target_url,anchor"
 *
 * GSC's API does not expose the links report, so CSV import + our own
 * re-crawler is the honest architecture (the same one commercial monitors use).
 */
export function importBacklinks(projectId, text) {
  const insert = db.prepare(
    `INSERT INTO backlinks (project_id, source_url, target_url, anchor)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(project_id, source_url) DO NOTHING`
  );

  let added = 0;
  let skipped = 0;
  const tx = db.transaction((lines) => {
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      // Split CSV-ish rows; the first http(s) cell is the source URL.
      const cells = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
      const source = cells.find((c) => /^https?:\/\//i.test(c));
      if (!source) {
        skipped++;
        continue;
      }
      const rest = cells.filter((c) => c !== source);
      const target = rest.find((c) => /^https?:\/\//i.test(c)) || null;
      const anchor = rest.find((c) => c && !/^https?:\/\//i.test(c) && !/^\d+$/.test(c)) || null;
      const info = insert.run(projectId, source, target, anchor);
      if (info.changes > 0) added++;
      else skipped++;
    }
  });

  tx(text.split(/\r?\n/));
  return { added, skipped };
}
