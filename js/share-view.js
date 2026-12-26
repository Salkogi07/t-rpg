'use strict';
// 공유 링크로 연 대화 읽기 화면. 로그인 정보나 앱의 다른 기능은 불러오지 않는다
(() => {
  const { byId, make } = TRPG.util, { supabaseUrl, supabaseKey } = window.TRPG_CONFIG;
  const token = location.hash.slice(1), REFRESH_MS = 30000, GROUP_GAP_MS = 5 * 60 * 1000, KIND_LABELS = { ooc: '잡담' }, LOG_PREFIXES = ['[전투] ', '[거래] ', '[상점 열림] '];
  let messages = [], hasMore = false, loading = false;

  // 서버에서 한 쪽을 읽는다. 링크가 틀렸거나 끊겼으면 null이 온다
  async function read(before = null) {
    const response = await fetch(`${supabaseUrl}/rest/v1/rpc/read_shared_chat`, { method: 'POST', headers: { apikey: supabaseKey, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_token: token, p_before: before }), cache: 'no-store', referrerPolicy: 'no-referrer' });
    if (!response.ok) throw new Error('http ' + response.status); return response.json();
  }
  // 대화 대신 안내를 보여 준다
  function showNotice(text) { messages = []; byId('shareTimeline').replaceChildren(make('p', { className: 'shareNotice', textContent: text })); byId('shareMore').hidden = true; }
  // 서버가 남긴 기록 글은 앞의 표시를 떼고, 거래 글은 한 줄로 잇는다
  function readable({ kind, body }) { const prefix = kind === 'narration' && LOG_PREFIXES.find(mark => body.startsWith(mark)); return prefix ? body.slice(prefix.length).split('\n').join(prefix === '[거래] ' ? ' · ' : '\n') : body; }
  // 글 하나를 만든다. 같은 사람이 이어 쓴 글은 이름을 생략한다
  function row(message, previous) {
    const when = new Date(message.created_at), joined = previous && message.kind !== 'narration' && previous.kind !== 'narration' && previous.speaker === message.speaker && (previous.kind === 'ooc') === (message.kind === 'ooc') && when - new Date(previous.created_at) < GROUP_GAP_MS;
    const text = readable(message), clock = make('time', { textContent: when.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) }), photo = message.photos > 0 && make('small', { className: 'cap', textContent: `사진 ${message.photos}장 (공유 링크에서는 보이지 않음)` });
    if (message.kind === 'narration') return make('article', { className: 'message narration' }, make('p', { textContent: text, hidden: !text.trim() }), photo);
    return make('article', { className: `message ${message.kind}${joined ? ' joined' : ''}` }, joined ? clock : make('span', { className: 'avatar', textContent: [...message.speaker][0] || '?' }), make('div', { className: 'content' }, !joined && make('header', {}, make('b', { textContent: message.speaker }), KIND_LABELS[message.kind] && make('small', { className: 'tag', textContent: KIND_LABELS[message.kind] }), clock), make('p', { textContent: text, hidden: !text.trim() }), photo));
  }
  // 불러온 글을 날짜별로 나누어 그린다
  function paint() {
    const nodes = []; let day = '', previous = null;
    for (const message of messages) { const now = new Date(message.created_at).toLocaleDateString('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' }); if (now !== day) { nodes.push(make('div', { className: 'day', textContent: now })); day = now; previous = null; } nodes.push(row(message, previous)); previous = message; }
    byId('shareTimeline').replaceChildren(...(nodes.length ? nodes : [make('p', { className: 'shareNotice', textContent: '아직 대화가 없습니다.' })])); byId('shareMore').hidden = !hasMore;
  }
  // 최근 대화를 읽는다. 다시 읽을 때는 이미 불러온 이전 글을 남기고, 맨 아래를 보던 중이면 맨 아래로 옮긴다
  async function refresh(first = false) {
    if (loading) return; loading = true;
    try {
      const page = await read(); if (!page) { showNotice('열 수 없는 링크입니다. 기간이 끝났거나 키퍼가 끊은 링크일 수 있습니다.'); clearInterval(timer); return; }
      const root = document.documentElement, atBottom = first || innerHeight + scrollY >= root.scrollHeight - 80, oldest = page.messages[0]?.id ?? 0, kept = messages.filter(({ id }) => id < oldest);
      if (!kept.length) hasMore = page.more; messages = [...kept, ...page.messages]; byId('shareCampaign').textContent = page.campaign || '대화'; byId('shareTitle').textContent = page.title; document.title = `${page.title} · ${page.campaign || '대화'}`; paint();
      if (atBottom) scrollTo(0, root.scrollHeight);
    } catch (error) { console.warn('[ShareView]', error.message); if (first) showNotice('대화를 불러오지 못했습니다. 잠시 뒤 새로고침해 주세요.'); } finally { loading = false; }
  }
  // 이전 대화를 앞에 붙인다. 보던 글의 위치는 그대로 둔다
  async function loadOlder() {
    if (loading || !messages.length) return; loading = true; byId('shareMore').disabled = true;
    try { const page = await read(messages[0].id), before = document.documentElement.scrollHeight; if (page) { messages = [...page.messages, ...messages]; hasMore = page.more; paint(); scrollBy(0, document.documentElement.scrollHeight - before); } } catch (error) { console.warn('[ShareView]', error.message); } finally { loading = false; byId('shareMore').disabled = false; }
  }
  byId('shareMore').onclick = loadOlder; addEventListener('hashchange', () => location.reload());
  const timer = setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MS); refresh(true);
})();
