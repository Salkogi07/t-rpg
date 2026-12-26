'use strict';
// 대화 공유 링크: 키퍼가 이야기 하나를 골라, 로그인 없이 대화만 읽을 수 있는 링크를 만들고 끊는다
TRPG.shareLinks = (() => {
  const { make, fillSelect, report, toast } = TRPG.util, { store, api } = TRPG;
  const PERIODS = [['7', '7일'], ['30', '30일'], ['90', '90일'], ['', '끊을 때까지']], SHARE_PAGE = 'share.html';
  const button = (text, onclick, className = 'plain') => make('button', { type: 'button', textContent: text, onclick, className }), field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
  // 공유할 수 있는 곳. 개인 이야기는 넣지 않는다
  const places = () => [['', '전체 이야기'], ...[...store.state.scenes.keys()].map(id => [id, store.channelName(id)])];
  const placeName = sceneId => places().find(([id]) => id === (sceneId ?? ''))?.[1] ?? '지워진 장';

  // 관리 창에 넣을 공유 링크 칸을 만든다
  function panel(goBack) {
    const place = make('select', { id: 'sharePlace' }), period = make('select', { id: 'sharePeriod' }), withOoc = make('input', { type: 'checkbox', id: 'shareOoc' }), list = make('div', { id: 'shareList' }), here = store.state.channelId;
    fillSelect(place, places(), store.state.scenes.has(here) ? here : ''); fillSelect(period, PERIODS, '30');
    const form = make('form', { onsubmit: async event => {
      event.preventDefault(); event.submitter.disabled = true;
      try { showLink(store.channelName(place.value || null), await api.createShareLink(place.value || null, withOoc.checked, period.value ? Number(period.value) : null), goBack); } catch (error) { report('ShareLinks', error); event.submitter.disabled = false; }
    } }, field('보여 줄 이야기', place), field('쓸 수 있는 기간', period), make('label', { className: 'tick' }, withOoc, make('span', { textContent: '잡담도 보여 주기' })), make('button', { textContent: '공유 링크 만들기' }));
    paintList(list);
    return [make('h3', { textContent: '대화 공유 링크' }), make('p', { className: 'cap', textContent: '링크를 가진 사람은 로그인하지 않아도 고른 이야기의 글만 읽을 수 있습니다. 새로 쓰는 글도 보입니다. 시트, 주사위, 사진, 상점, 지도, 계정 이름은 보이지 않습니다.' }), form, list];
  }
  // 지금 쓸 수 있는 링크를 보여 준다. 끊으면 바로 열리지 않는다
  async function paintList(box) {
    try {
      const links = (await api.loadShareLinks()).filter(link => !link.expires_at || Date.parse(link.expires_at) > Date.now());
      box.replaceChildren(...links.map(link => make('div', { className: 'invite' }, make('span', { textContent: `${placeName(link.scene_id)} · ${link.show_ooc ? '잡담 포함' : '잡담 제외'} · ${link.expires_at ? `${new Date(link.expires_at).toLocaleDateString('ko-KR')}까지` : '기간 없음'}` }), button('링크 끊기', async event => { event.target.disabled = true; try { await api.deleteShareLink(link.id); toast('링크를 끊었습니다. 이제 열리지 않습니다'); } catch (error) { report('ShareLinks', error); } paintList(box); }, 'plain danger'))));
    } catch (error) { report('ShareLinks', error); }
  }
  // 새 링크를 한 번만 보여 준다. 토큰은 # 뒤에 두어 서버 기록에 남지 않게 한다
  function showLink(name, token, goBack) {
    const value = new URL(`${SHARE_PAGE}#${token}`, location.href.split('#')[0]).href, box = make('input', { id: 'shareValue', readOnly: true, value });
    TRPG.dialogs.open(make('h2', { textContent: `${name} 공유 링크` }), make('p', { textContent: '이 링크를 가진 사람은 누구나 대화를 읽을 수 있으니 필요한 사람에게만 보내 주세요. 이 창을 닫으면 다시 볼 수 없고, 잃어버리면 새로 만들면 됩니다.' }), box, make('div', { className: 'actions' }, button('관리로 돌아가기', goBack), button('복사', async () => { try { await navigator.clipboard.writeText(value); toast('복사했습니다'); } catch { box.select(); toast('글자를 선택했습니다. Ctrl+C로 복사해 주세요'); } }, '')));
  }
  return { panel };
})();
