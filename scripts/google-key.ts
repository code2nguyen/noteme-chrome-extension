// Gives the build in dist/ the ID Noteme has in the Chrome Web Store, to try Google Drive with it: Google only lets
// that ID sign in. Not for a release: the store gives the ID itself, and package-extension.ts refuses a build with a key.
//
//   npm run build && npm run google:key     -> then load dist/noteme-chrome-extension unpacked
//
// In a Chrome profile kept for this. Where Noteme is installed from the store, a build with the same ID takes its place
// and works on its notes.

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** The public key of the store's item (Developer Dashboard > Package): the ID is worked out from it. Not a secret. */
const KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAjfv7JvjNGunvJhTfexhTvDgru9widXT/4BdzbQ+vn9zYIgePtema06+i2KT30o3Sd2gK3Ch8URl2ohKKg54v6J6+7DoU95nmnZhokRSa4J5HXXf4vYXDp3AiW0SDx8n5J3tp3yAeaqenXpFcF64RUig439+PABVbxW1ol684+l0jqHdppKpvkkDG+gRot4rcfia7zUml31e85zQoxTnxHQcJWy5Vzc3+JAqXYUBYwA04Ye+3K1ARe8AwNrdRbJmCRHCDAdF7PbuOokKJJ37K7l9GTwKJA17cwvYEWHS3nNZjM57LuS6uuRAcs5ZneZ4WdOhokGoJ376IvOu+o3cg9wIDAQAB';

const path = resolve(import.meta.dirname, '..', 'dist/noteme-chrome-extension/manifest.json');
const manifest = JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
writeFileSync(path, JSON.stringify({ ...manifest, key: KEY }, null, 2) + '\n');
console.log('The build has the store ID of Noteme. Load it in a Chrome profile kept for tests.');
