'use strict';
// 채팅 사진: 보낼 사진을 고르고, 올리고, 글 안에 보여 준다
TRPG.chatImages = (() => {
  const { byId, make, report, toast } = TRPG.util, { api } = TRPG;
  const MAX_IMAGES = 4, SINGLE_WIDTH = 420, SINGLE_HEIGHT = 320, URL_SECONDS = 3600, REFRESH_MARGIN_MS = 5 * 60 * 1000, ACCEPTED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];
  const waiting = [], urls = new Map(), requests = new Map();
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });

  // 사진 고르기, 붙여넣기, 끌어다 놓기를 연결한다
  function build() {
    const picker = byId('imageFile'), chat = byId('chatView'), hasFiles = event => canAttach() && [...event.dataTransfer?.types ?? []].includes('Files');
    byId('pickImage').onclick = () => picker.click();
    picker.onchange = () => { add(picker.files); picker.value = ''; };
    byId('messageBody').addEventListener('paste', event => { const files = [...event.clipboardData?.files ?? []].filter(file => file.type.startsWith('image/')); if (files.length && canAttach()) { event.preventDefault(); add(files); } });
    chat.addEventListener('dragover', event => { if (hasFiles(event)) { event.preventDefault(); chat.classList.add('dropping'); } });
    chat.addEventListener('dragleave', event => { if (!chat.contains(event.relatedTarget)) chat.classList.remove('dropping'); });
    chat.addEventListener('drop', event => { chat.classList.remove('dropping'); if (hasFiles(event)) { event.preventDefault(); add(event.dataTransfer.files); } });
  }
  // 글을 쓸 수 있고, 쓴 글을 고치는 중이 아닐 때만 사진을 붙인다
  const canAttach = () => !byId('composer').hidden && !byId('pickImage').disabled;
  // 고른 파일을 검사해 보낼 사진 목록에 넣는다
  function add(files) {
    for (const file of files) {
      if (!ACCEPTED_TYPES.includes(file.type) || file.size > api.CHAT_IMAGE_INPUT_LIMIT) { toast('PNG, JPG, WEBP, GIF 사진(40MB 이하)만 올릴 수 있습니다'); continue; }
      if (waiting.length >= MAX_IMAGES) { toast(`사진은 한 번에 ${MAX_IMAGES}장까지 올릴 수 있습니다`); break; }
      waiting.push({ file, preview: URL.createObjectURL(file) });
    }
    paintWaiting(); byId('messageBody').focus();
  }
  // 보낼 사진을 입력창 위에 작게 보여 준다
  function paintWaiting() {
    const box = byId('imageTray'); box.hidden = !waiting.length;
    box.replaceChildren(...waiting.map((item, index) => { const drop = button('빼기', () => { discard(item); paintWaiting(); }); drop.ariaLabel = `${index + 1}번째 사진 빼기`; return make('figure', {}, make('img', { src: item.preview, alt: `보낼 사진 ${index + 1}` }), drop); }));
  }
  // 보낼 목록에서 사진 하나를 빼고 미리보기 메모리를 비운다
  function discard(item) { const index = waiting.indexOf(item); if (index >= 0) waiting.splice(index, 1); URL.revokeObjectURL(item.preview); }

  // 사진을 올린 뒤 글을 보낸다. 중간에 실패하면 올린 사진을 지우고, 고른 사진은 다시 보낼 수 있게 남긴다
  async function sendWith(sendMessage) {
    const items = [...waiting], paths = [];
    try {
      for (const { file } of items) paths.push(await api.addChatImage(file));
      const row = await sendMessage(paths); items.forEach(discard); paintWaiting(); return row;
    } catch (error) { if (paths.length) api.removeChatImages(paths).catch(() => {}); throw error; }
  }

  // 사진을 볼 임시 주소를 받는다. 같은 사진을 여러 번 묻지 않고 만료 전까지 다시 쓴다
  function urlOf(path) {
    const known = urls.get(path); if (known && known.until > Date.now()) return Promise.resolve(known.url);
    if (!requests.has(path)) requests.set(path, api.chatImageUrl(path, URL_SECONDS).then(url => { urls.set(path, { url, until: Date.now() + URL_SECONDS * 1000 - REFRESH_MARGIN_MS }); return url; }).finally(() => requests.delete(path)));
    return requests.get(path);
  }
  // 파일 이름에 적힌 가로와 세로를 읽는다. 불러오기 전에 자리를 잡아 대화가 흔들리지 않게 한다
  function sizeOf(path) { const [, width, height] = /_(\d+)x(\d+)\.\w+$/.exec(path) ?? [null, 4, 3]; return { width: Math.max(1, Number(width)), height: Math.max(1, Number(height)) }; }
  // 글에 붙은 사진 묶음을 만든다. 누르면 크게 보인다
  function gallery(paths) {
    if (!paths?.length) return null;
    return make('div', { className: 'chatImages' + (paths.length > 1 ? ' many' : '') }, ...paths.map((path, index) => {
      const image = make('img', { alt: `올린 사진 ${index + 1}`, decoding: 'async', ...sizeOf(path) }), { width, height } = sizeOf(path), scale = Math.min(1, SINGLE_WIDTH / width, SINGLE_HEIGHT / height), open = make('button', { type: 'button', className: 'chatImage', title: '크게 보기', onclick: event => { event.preventDefault(); view(paths, index); } }, image);
      if (paths.length === 1) { open.style.width = Math.max(40, Math.round(width * scale)) + 'px'; open.style.aspectRatio = `${width} / ${height}`; }
      const fail = () => { urls.delete(path); open.replaceChildren('사진을 불러오지 못했습니다'); open.classList.add('missing'); };
      image.onerror = fail; const known = urls.get(path);
      if (known && known.until > Date.now()) image.src = known.url; else urlOf(path).then(url => { image.src = url; }, fail);
      return open;
    }));
  }
  // 사진을 큰 창으로 본다. 여러 장이면 앞뒤로 넘기고, 사진을 누르면 원래 크기로 바뀐다
  function view(paths, start) {
    let index = start; const image = make('img', { alt: '크게 본 사진' }), stage = make('div', { className: 'photoStage' }, image), count = make('span');
    const show = async step => { index = (index + step + paths.length) % paths.length; count.textContent = paths.length > 1 ? `${index + 1} / ${paths.length}` : ''; stage.classList.remove('full'); const wanted = paths[index]; try { const url = await urlOf(wanted); if (paths[index] === wanted) image.src = url; } catch (error) { report('ChatImages', error); } };
    const full = button('원래 크기', () => { full.textContent = stage.classList.toggle('full') ? '화면에 맞추기' : '원래 크기'; }); image.onclick = () => full.click();
    const move = step => { full.textContent = '원래 크기'; show(step); }, panel = make('div', { className: 'photoView', onkeydown: event => { const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (step && paths.length > 1) { event.preventDefault(); move(step); } } }, stage, make('div', { className: 'actions' }, count, paths.length > 1 && button('이전', () => move(-1)), paths.length > 1 && button('다음', () => move(1)), full, button('닫기', () => byId('dialog').close(), '')));
    TRPG.dialogs.open(panel); byId('dialog').classList.add('wide', 'photo'); show(0);
  }
  // 글과 함께 지워야 할 사진 파일을 정리한다. 실패해도 글 삭제는 그대로 둔다
  async function clean(paths = []) { try { await api.cleanChatImages(paths); } catch (error) { console.warn('[ChatImages]', error?.code || '', error?.message || error); } }
  // 로그인한 사람이 바뀌면 고른 사진과 받은 주소를 지운다
  function reset() { [...waiting].forEach(discard); urls.clear(); requests.clear(); paintWaiting(); }

  return { build, sendWith, gallery, clean, reset, hasWaiting: () => waiting.length > 0 };
})();
