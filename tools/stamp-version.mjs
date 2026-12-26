// 배포 전에 실행함: node tools/stamp-version.mjs
// css와 js 내용으로 버전을 만들어 주소 뒤에 붙인다. 내용이 바뀌면 주소도 바뀌어 브라우저가 옛 파일을 쓰지 않는다
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_FOLDER = join(dirname(fileURLToPath(import.meta.url)), '..'), ASSET_FOLDERS = ['css', 'js'], PAGES = ['index.html', 'share.html'];

// 폴더 안의 css, js 파일 경로를 모두 찾아 이름 순서로 돌려준다
function listAssets(folder) {
  return readdirSync(join(ROOT_FOLDER, folder), { recursive: true }).map(name => join(folder, name)).filter(path => /\.(css|js)$/.test(path)).sort();
}

// 모든 파일의 내용을 합쳐 짧은 버전 이름을 만든다
function makeVersion() {
  const hash = createHash('sha256');
  for (const path of ASSET_FOLDERS.flatMap(listAssets)) hash.update(path).update(readFileSync(join(ROOT_FOLDER, path)));
  return hash.digest('hex').slice(0, 10);
}

// 화면 파일에 적힌 css, js 주소와 버전 표시를 새 버전으로 바꾼다
function stampPage(page, version) {
  const path = join(ROOT_FOLDER, page), html = readFileSync(path, 'utf8');
  writeFileSync(path, html
    .replace(/((?:src|href)="(?:css|js)\/[^"?]+)(?:\?v=[^"]*)?"/g, `$1?v=${version}"`)
    .replace(/(<meta name="app-version" content=")[^"]*"/, `$1${version}"`));
}

const version = makeVersion();
for (const page of PAGES) stampPage(page, version);
console.log(`version ${version}`);
