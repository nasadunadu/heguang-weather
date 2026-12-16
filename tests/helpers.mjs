import path from 'node:path';
import { pathToFileURL } from 'node:url';

export function distDir() {
  const dir = process.env.HEGUANG_TEST_DIST;
  if (!dir) {
    throw new Error('HEGUANG_TEST_DIST is not set; run tests through `npm test`');
  }
  return dir;
}

export async function loadCompiledService(relativePath) {
  const url = pathToFileURL(path.join(distDir(), relativePath)).href;
  return import(url);
}
