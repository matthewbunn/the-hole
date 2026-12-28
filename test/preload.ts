import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// A household of six: two Keepers and four members, so roles, PINs and long lists are all covered.
process.env.BURROW_FAMILY_CONFIG ??= join(import.meta.dir, 'fixtures', 'family.json');

// Pictures and sound a test stores go to a folder of their own, never the app's.
if (!process.env.BURROW_MEDIA) {
  const media = mkdtempSync(join(tmpdir(), 'hearth-test-media-'));
  process.env.BURROW_MEDIA = media;
  process.on('exit', () => rmSync(media, { recursive: true, force: true }));
}
