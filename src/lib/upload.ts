import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';

export async function saveUpload(file: File, folder: string) {
  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = path.extname(file.name) || '';
  const safeExt = ext.slice(0, 12).replace(/[^a-zA-Z0-9.]/g, '');
  const name = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
  const dir = path.join(process.cwd(), 'public', 'uploads', folder);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), bytes);
  return `/uploads/${folder}/${name}`;
}
