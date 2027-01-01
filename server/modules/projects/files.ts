import { z } from 'zod';
import type { DB } from '../../db.ts';
import { badRequest, notFound } from '../../lib/http.ts';
import { rid } from '../../lib/ids.ts';
import { classifyMedia } from '../../media.ts';
import type { Change } from './model.ts';

// Never expose these bytes on the household-wide media route. The board ACL
// is checked on each download and the file name is never used as a path.
export const fileSchema = z.strictObject({
  id: z.string().regex(/^file_[a-f0-9]{20}$/),
  code: z.string(),
  issue: z.int().positive(),
  name: z
    .string()
    .min(1)
    .max(160)
    .regex(/^[^/\\\x00-\x1f\x7f]+$/),
  data: z.string().min(1).max(6990508),
});
type ProjectFile = z.infer<typeof fileSchema>;

function decode(data: string) {
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > 5 * 1024 * 1024 || bytes.toString('base64') !== data)
    throw badRequest('Choose a file up to 5 MiB');
  const kind =
    bytes.subarray(0, 5).toString() === '%PDF-' ? { ext: 'pdf', mime: 'application/pdf' } : classifyMedia(bytes);
  if (!kind) throw badRequest('Choose a PDF, supported photo or audio file');
  return { bytes, ...kind };
}

export function putFile(db: DB, row: ProjectFile) {
  if (!fileSchema.safeParse(row).success) throw badRequest('Invalid file name or attachment');
  decode(row.data);
  db.query('INSERT INTO projects_files(id,code,issue,name,data) VALUES (?,?,?,?,?)').run(
    row.id,
    row.code,
    row.issue,
    row.name,
    row.data,
  );
}

export function updateFiles(db: DB, code: string, action: Change) {
  if (action.op === 'attach') {
    putFile(db, { id: rid('file'), code, issue: action.number, name: action.name, data: action.data });
  } else if (action.op === 'detach') {
    if (
      !db.query('DELETE FROM projects_files WHERE id=? AND code=? AND issue=?').run(action.id, code, action.number)
        .changes
    )
      throw notFound('Attachment not found');
  }
}
export function listFiles(db: DB, codes: Set<string>) {
  return db
    .query<Omit<ProjectFile, 'data'>, []>('SELECT id,code,issue,name FROM projects_files ORDER BY rowid')
    .all()
    .filter((f) => codes.has(f.code));
}
export function download(db: DB, id: string, codes: Set<string>) {
  const file = db.query<ProjectFile, [string]>('SELECT * FROM projects_files WHERE id=?').get(id);
  if (!file || !codes.has(file.code)) throw notFound();
  const { bytes, mime, ext } = decode(file.data);
  const name =
    file.name
      .replace(/\.[^.]*$/, '')
      .replace(/[^a-zA-Z0-9 _-]/g, '_')
      .trim() || 'attachment';
  return new Response(bytes, {
    headers: {
      'content-type': mime,
      'content-disposition': 'attachment; filename="' + name + '.' + ext + '"',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}
