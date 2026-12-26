'use strict';
// 비공개 저장소의 사진을 볼 임시 주소를 받아 둔다. 같은 사진을 여러 번 묻지 않고 만료 전까지 다시 쓴다
TRPG.signedUrls = loadUrl => {
  const URL_SECONDS = 3600, REFRESH_MARGIN_MS = 5 * 60 * 1000, urls = new Map(), requests = new Map();
  // 이미 받은 주소가 아직 쓸 만하면 돌려준다
  const known = path => { const saved = urls.get(path); return saved && saved.until > Date.now() ? saved.url : null; };
  // 주소를 받는다. 받는 중이면 같은 요청을 함께 기다린다
  function get(path) {
    const saved = known(path); if (saved) return Promise.resolve(saved);
    if (!requests.has(path)) requests.set(path, loadUrl(path, URL_SECONDS).then(url => { urls.set(path, { url, until: Date.now() + URL_SECONDS * 1000 - REFRESH_MARGIN_MS }); return url; }).finally(() => requests.delete(path)));
    return requests.get(path);
  }
  return { known, get, forget: path => urls.delete(path), clear: () => urls.clear() };
};
