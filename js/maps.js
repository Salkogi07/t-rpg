'use strict';
// 지도: 키퍼가 사진을 올려 공개 범위를 정하고, 모두가 확대하고 움직여 본다
TRPG.maps = (() => {
  const { byId, make, fillSelect, report, toast } = TRPG.util, { store, api } = TRPG;
  const URL_SECONDS = 3600, REFRESH_MARGIN_MS = 5 * 60 * 1000, ZOOM = { min: 1, max: 8, step: 1.4 }, TITLE_LIMIT = 60;
  const urls = new Map(), pointers = new Map(); let shownId = null, view = { scale: 1, x: 0, y: 0 }, spread = 0;
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className });

  // 화면의 틀을 만들고 끌기, 확대를 연결한다
  function build() {
    const stage = make('div', { id: 'mapStage', tabIndex: 0, ariaLabel: '지도. 끌어서 움직이고 휠이나 두 손가락으로 확대합니다' }, make('img', { id: 'mapImage', alt: '', draggable: false }), make('p', { id: 'mapEmpty' }));
    byId('mapView').append(make('div', { id: 'mapPick' }), stage, make('div', { className: 'mapTools' }, button('축소', () => zoom(1 / ZOOM.step)), make('span', { id: 'mapZoom' }), button('확대', () => zoom(ZOOM.step)), button('전체 보기', resetView)), make('div', { id: 'mapAdmin' }));
    stage.addEventListener('wheel', event => { event.preventDefault(); const box = stage.getBoundingClientRect(); zoom(event.deltaY < 0 ? 1.15 : 1 / 1.15, event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2); }, { passive: false });
    stage.addEventListener('pointerdown', event => { stage.setPointerCapture(event.pointerId); pointers.set(event.pointerId, event); spread = distance(); });
    stage.addEventListener('pointermove', event => {
      const before = pointers.get(event.pointerId); if (!before) return; pointers.set(event.pointerId, event);
      if (pointers.size === 1) { view.x += event.clientX - before.clientX; view.y += event.clientY - before.clientY; place(); }
      else { const now = distance(); if (spread && now) zoom(now / spread); spread = now; }
    });
    for (const name of ['pointerup', 'pointercancel']) stage.addEventListener(name, event => { pointers.delete(event.pointerId); spread = distance(); });
    stage.addEventListener('keydown', event => { const move = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[event.key]; if (move) { event.preventDefault(); view.x += move[0]; view.y += move[1]; place(); } if (event.key === '+' || event.key === '=') zoom(ZOOM.step); if (event.key === '-') zoom(1 / ZOOM.step); });
  }
  // 두 손가락 사이의 거리
  function distance() { const [first, second] = [...pointers.values()]; return second ? Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY) : 0; }
  // 지도가 화면 밖으로 사라지지 않게 위치를 제한하고 적용한다
  function place() {
    const stage = byId('mapStage'), roomX = stage.clientWidth * view.scale / 2, roomY = stage.clientHeight * view.scale / 2; view.x = Math.max(-roomX, Math.min(roomX, view.x)); view.y = Math.max(-roomY, Math.min(roomY, view.y));
    byId('mapImage').style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`; byId('mapZoom').textContent = Math.round(view.scale * 100) + '%';
  }
  // 가리킨 곳을 중심으로 확대하거나 축소한다
  function zoom(factor, x = 0, y = 0) { const next = Math.max(ZOOM.min, Math.min(ZOOM.max, view.scale * factor)), ratio = next / view.scale; view = { scale: next, x: x - (x - view.x) * ratio, y: y - (y - view.y) * ratio }; if (next === 1) view.x = view.y = 0; place(); }
  function resetView() { view = { scale: 1, x: 0, y: 0 }; place(); }

  // 비공개 지도를 볼 임시 주소를 받는다. 만료되기 전까지 다시 쓴다
  async function urlOf(map) {
    const known = urls.get(map.path); if (known && known.until > Date.now()) return known.url;
    const url = await api.mapUrl(map.path, URL_SECONDS); urls.set(map.path, { url, until: Date.now() + URL_SECONDS * 1000 - REFRESH_MARGIN_MS }); return url;
  }
  // 지금 이야기와 상위 장의 지도를 먼저 놓는다
  function sorted() { const { channelId, scenes, maps } = store.state, near = [channelId, scenes.get(channelId)?.parent_id].filter(Boolean), rank = map => { const index = near.indexOf(map.scene_id); return index >= 0 ? index : map.scene_id ? 3 : 2; }; return [...maps.values()].sort((a, b) => rank(a) - rank(b)); }
  // 고른 지도를 불러와 보여 준다
  async function show(id) {
    const map = store.state.maps.get(id), image = byId('mapImage'); shownId = map?.id ?? null; resetView(); image.hidden = true; byId('mapEmpty').hidden = false; byId('mapEmpty').textContent = map ? '지도를 불러오는 중입니다.' : store.isAdmin() ? '아직 지도가 없습니다. 아래에서 사진을 올려 주세요.' : '지금 볼 수 있는 지도가 없습니다.'; paintList();
    if (!map) { image.removeAttribute('src'); return; }
    try { const url = await urlOf(map); if (shownId !== map.id) return; image.onload = () => { image.hidden = false; byId('mapEmpty').hidden = true; }; image.onerror = () => { urls.delete(map.path); byId('mapEmpty').textContent = '지도를 불러오지 못했습니다.'; }; image.alt = map.title; image.src = url; } catch (error) { report('Maps', error); byId('mapEmpty').textContent = '지도를 불러오지 못했습니다.'; }
  }
  // 지도 목록과 키퍼용 관리 칸을 그린다
  function paint() {
    if (store.state.dock !== 'maps') return;
    if (!store.state.maps.has(shownId)) show(sorted()[0]?.id ?? null); else paintList();
  }
  const placeName = map => map.scene_id ? store.channelName(map.scene_id) : '모두';
  function paintList() {
    const list = sorted(), map = store.state.maps.get(shownId), admin = store.isAdmin();
    byId('mapPick').replaceChildren(...list.map(item => { const pick = button(`${item.title}${item.is_visible ? '' : ' (숨김)'}`, () => show(item.id), 'chipPick'); pick.title = placeName(item); pick.setAttribute('aria-pressed', item.id === shownId); return pick; }));
    if (!admin) { byId('mapAdmin').replaceChildren(); return; } if (byId('mapAdmin').contains(document.activeElement) && ['INPUT', 'SELECT'].includes(document.activeElement.tagName)) return;
    byId('mapAdmin').replaceChildren(map && make('div', { className: 'mapNow' }, make('div', {}, make('b', { textContent: map.title }), make('small', { textContent: `${placeName(map)} · ${map.is_visible ? '참가자에게 공개 중' : '키퍼만 볼 수 있음'}` })), button(map.is_visible ? '숨기기' : '공개하기', () => change(map, { is_visible: !map.is_visible }), map.is_visible ? 'plain' : 'gold'), button('고치기', () => edit(map)), button('삭제', () => remove(map), 'plain danger')) || '', button('지도 사진 올리기', () => edit(null), ''));
  }
  // 볼 수 있는 사람을 고르는 칸을 만든다
  function placeSelect(selected) { const select = make('select'); fillSelect(select, [['', '모두 (전체 이야기)'], ...[...store.state.scenes.keys()].map(id => [id, store.channelName(id) + ' 참가자'])], selected ?? ''); return select; }
  // 지도를 올리거나 이름, 공개 범위를 고치는 창을 연다
  function edit(map) {
    const title = make('input', { value: map?.title ?? '', maxLength: TITLE_LIMIT, required: true, placeholder: '예: 지하실 1층', autocomplete: 'off' }), file = make('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', required: !map }), place = placeSelect(map ? map.scene_id : store.state.scenes.has(store.state.channelId) ? store.state.channelId : ''), visible = make('input', { type: 'checkbox', checked: map?.is_visible ?? false }), submit = make('button', { textContent: map ? '저장' : '올리기' }), field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
    file.onchange = () => { if (!title.value && file.files[0]) title.value = file.files[0].name.replace(/\.[^.]+$/, '').slice(0, TITLE_LIMIT); };
    TRPG.dialogs.open(make('form', { onsubmit: async event => {
      event.preventDefault(); submit.disabled = true; const values = { title: title.value.trim(), scene_id: place.value || null, is_visible: visible.checked };
      try { const saved = map ? await api.saveMap(map.id, values) : await api.addMap(file.files[0], values); store.state.maps.set(saved.id, saved); byId('dialog').close(); if (map) paintList(); else show(saved.id); toast(map ? '저장했습니다' : '지도를 올렸습니다'); } catch (error) { if (error?.code === '22023' || error instanceof DOMException) toast('PNG, JPG, WEBP 사진(40MB 이하)만 올릴 수 있습니다'); else report('Maps', error); submit.disabled = false; }
    } }, make('h2', { textContent: map ? '지도 고치기' : '지도 올리기' }), !map && field('사진', file), field('이름', title), field('볼 수 있는 사람', place), make('label', { className: 'tick' }, visible, make('span', { textContent: '바로 공개 (끄면 키퍼만 봄)' })), make('p', { className: 'cap', textContent: '사진의 위치 정보는 지우고 올립니다.' }), make('div', { className: 'actions' }, button('취소', () => byId('dialog').close()), submit)));
  }
  async function change(map, values) { try { store.state.maps.set(map.id, await api.saveMap(map.id, values)); paintList(); } catch (error) { report('Maps', error); } }
  // 확인한 뒤 지도와 파일을 지운다
  async function remove(map) { if (!await TRPG.dialogs.confirm(`"${map.title}" 지도를 삭제할까요? 되돌릴 수 없습니다.`, '지도 삭제')) return; try { await api.deleteMap(map); store.state.maps.delete(map.id); paint(); } catch (error) { report('Maps', error); } }
  const apply = rows => { store.state.maps = new Map(rows.map(row => [row.id, row])); };
  // 로그인한 사람이 바뀌면 받은 주소와 그림을 지운다
  function reset() { urls.clear(); shownId = null; byId('mapImage').removeAttribute('src'); byId('mapImage').hidden = true; byId('mapPick').replaceChildren(); byId('mapAdmin').replaceChildren(); }

  return { build, paint, apply, reset };
})();
