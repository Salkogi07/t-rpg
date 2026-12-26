'use strict';
// 로그인, 내 정보, 관리, 확인 창
TRPG.dialogs = (() => {
  const { byId, make, fillSelect, report, toast, explain } = TRPG.util;
  const { store, api } = TRPG;
  // 앱에서 정해 줄 수 있는 역할. 관리자(owner)는 여기서 주거나 뺄 수 없다
  const ROLES = [['guest', '승인 대기'], ['viewer', '열람자'], ['player', '플레이어'], ['admin', '키퍼']], OWNER_ROLE = ['owner', '관리자'], PASSWORD_MIN = 4;
  const dialog = byId('dialog');
  const field = (label, control) => make('label', {}, make('span', { textContent: label }), control);
  const closeButton = (text = '닫기') => make('button', { type: 'button', className: 'plain', textContent: text, onclick: () => dialog.close() });
  // 창의 내용을 바꾸고 연다
  function open(...nodes) { dialog.onclose = dialog.oncancel = null; dialog.classList.remove('wide', 'photo'); dialog.replaceChildren(...nodes); if (!dialog.open) dialog.showModal(); }

  // 되돌릴 수 없는 작업을 실행하기 전에 묻는다
  function confirm(text, action, dangerous = true) {
    return new Promise(resolve => {
      let accepted = false;
      open(make('h2', { textContent: action }), make('p', { textContent: text }), make('div', { className: 'actions' }, closeButton('취소'), make('button', { type: 'button', className: dangerous ? 'danger' : '', textContent: action, onclick: () => { accepted = true; dialog.close(); } })));
      dialog.onclose = () => resolve(accepted);
    });
  }

  // 되돌릴 수 없는 일을 하기 전에 정해진 문구를 그대로 적게 한다. 문구가 맞아야 버튼이 눌린다
  function confirmTyped(text, action, phrase) {
    return new Promise(resolve => {
      let accepted = false; const clean = value => value.normalize('NFC').replace(/\s+/g, ' ').trim();
      const input = make('input', { id: 'confirmPhrase', autocomplete: 'off', spellcheck: false, ariaLabel: '확인 문구', placeholder: phrase, oninput: () => { submit.disabled = clean(input.value) !== clean(phrase); } }), submit = make('button', { className: 'danger', textContent: action, disabled: true });
      open(make('h2', { textContent: action }), make('p', { textContent: text }), make('form', { onsubmit: event => { event.preventDefault(); if (clean(input.value) !== clean(phrase)) return; accepted = true; dialog.close(); } }, make('label', {}, make('span', {}, '삭제하려면 ', make('b', { className: 'confirmPhrase', textContent: phrase }), ' 을(를) 그대로 적어 주세요'), input), make('div', { className: 'actions' }, closeButton('취소'), submit)));
      dialog.onclose = () => resolve(accepted); input.focus();
    });
  }

  // 플레이어 캐릭터를 만드는 창을 연다. 키퍼는 담당 플레이어도 함께 정한다
  function createHero(onCreated) {
    const admin = store.isAdmin(), input = (placeholder, properties = {}) => make('input', { maxLength: 60, autocomplete: 'off', placeholder, ...properties });
    const name = input('예: 아리아', { required: true, id: 'heroName' }), species = input('예: 엘프'), job = input('예: 위저드'), level = make('input', { type: 'number', min: 1, max: 20, value: 1, required: true }), owner = make('select', { id: 'heroOwner' }), submit = make('button', { textContent: '만들기' });
    fillSelect(owner, [['', '나중에 정하기'], ...[...store.state.profiles.values()].filter(profile => profile.role === 'player').map(profile => [profile.id, profile.display_name])], '');
    open(make('form', { onsubmit: async event => {
      event.preventDefault(); const data = Object.fromEntries(Object.entries({ name: name.value, species: species.value, class: job.value, level: level.value }).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value)); if (!data.name) return;
      submit.disabled = true;
      try { const character = admin ? await api.createCharacter(data, false, 'pc', owner.value || null) : await api.createMyCharacter(data); dialog.close(); onCreated(character); toast('만들었습니다. 나머지는 시트에서 채워 주세요'); } catch (error) { report('Character', error); submit.disabled = false; }
    } }, make('h2', { textContent: admin ? '플레이어 캐릭터 만들기' : '내 캐릭터 만들기' }), make('p', { textContent: '이름만 정해도 됩니다. 능력치, HP, 무기 등은 다음에 열리는 시트에서 적거나 PDF로 불러옵니다.' }), field('이름', name), field('종족', species), field('클래스', job), field('레벨', level), admin && field('담당 플레이어', owner), make('div', { className: 'actions' }, closeButton('취소'), submit)));
    name.focus();
  }

  // 로그인 창을 연다
  function login() {
    const loginId = make('input', { required: true, autocomplete: 'username', autocapitalize: 'none', spellcheck: false }), password = make('input', { type: 'password', required: true, autocomplete: 'current-password' }), note = make('p', { className: 'error', role: 'alert' }), submit = make('button', { textContent: '로그인' });
    const form = make('form', {}, make('h2', { textContent: '로그인' }), make('p', { textContent: '열람만 한다면 로그인하지 않아도 됩니다.' }), field('아이디', loginId), field('비밀번호', password), note, make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', id: 'openJoin', textContent: '초대 코드로 가입', onclick: () => join() }), closeButton(), submit));
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true; note.textContent = '';
      try { await api.signIn(loginId.value.trim(), password.value); dialog.close(); } catch (error) { note.textContent = explain(error); password.value = ''; password.focus(); }
      submit.disabled = false;
    };
    open(form);
  }

  // 초대 코드를 확인한 뒤, 가입 또는 비밀번호 재설정 창을 연다
  function join(linkedCode = '') {
    const code = make('input', { id: 'joinCode', required: true, value: linkedCode, autocomplete: 'off', spellcheck: false }), note = make('p', { className: 'error', role: 'alert' }), submit = make('button', { textContent: '확인' });
    const form = make('form', {}, make('h2', { textContent: '초대 확인' }), make('p', { textContent: '키퍼에게 받은 초대 코드나 링크를 붙여 넣어 주세요.' }), field('초대 코드', code), note, make('div', { className: 'actions' }, closeButton(), submit));
    form.onsubmit = async event => {
      event.preventDefault(); submit.disabled = true; note.textContent = '';
      const value = code.value.trim().replace(/^.*#invite=/, '');
      try { register(value, await api.join({ code: value })); } catch (error) { note.textContent = explain(error); }
      submit.disabled = false;
    };
    open(form); if (linkedCode) form.requestSubmit();
  }
  // 아이디와 비밀번호를 정하고 바로 로그인한다
  function register(code, { name, reset }) {
    const loginId = make('input', { id: 'joinId', required: !reset, minLength: 3, maxLength: 20, pattern: '[A-Za-z0-9_]{3,20}', title: '영문, 숫자, 밑줄 3~20자', autocomplete: 'username', autocapitalize: 'none', spellcheck: false });
    const password = make('input', { id: 'joinPassword', type: 'password', required: true, minLength: PASSWORD_MIN, autocomplete: 'new-password' }), again = make('input', { id: 'joinAgain', type: 'password', required: true, autocomplete: 'new-password' });
    const note = make('p', { className: 'error', role: 'alert' }), submit = make('button', { textContent: reset ? '비밀번호 바꾸기' : '가입하기' });
    const form = make('form', {}, make('h2', { textContent: reset ? '비밀번호 다시 정하기' : `${name}님, 환영합니다` }), make('p', { textContent: reset ? `${name}님의 새 비밀번호를 정해 주세요.` : '앞으로 로그인할 때 쓸 아이디와 비밀번호를 정해 주세요. 이메일은 필요 없습니다.' }),
      !reset && field('아이디 (영문, 숫자, 밑줄 3~20자)', loginId), field(`비밀번호 (${PASSWORD_MIN}자 이상)`, password), field('비밀번호 확인', again), note, make('div', { className: 'actions' }, closeButton(), submit));
    form.onsubmit = async event => {
      event.preventDefault(); note.textContent = '';
      if (password.value !== again.value) { note.textContent = '두 비밀번호가 서로 다릅니다'; again.focus(); return; }
      submit.disabled = true;
      try {
        const result = await api.join({ code, loginId: loginId.value.trim(), password: password.value });
        if (location.hash) history.replaceState(null, '', location.href.split('#')[0]);
        await api.signIn(result.loginId, password.value); dialog.close(); toast(reset ? `비밀번호를 바꿨습니다. 아이디는 ${result.loginId} 입니다` : '가입했습니다');
      } catch (error) { note.textContent = explain(error); }
      submit.disabled = false;
    };
    open(form);
  }

  // 내 이름과 비밀번호를 바꾸는 창을 연다
  function account() {
    const me = store.state.profiles.get(store.state.userId), name = make('input', { value: me?.display_name || '', maxLength: 30, required: true });
    const password = make('input', { type: 'password', minLength: PASSWORD_MIN, required: true, autocomplete: 'new-password' }), role = [...ROLES, OWNER_ROLE].find(([key]) => key === me?.role)?.[1] || '승인 대기';
    const nameForm = make('form', { onsubmit: async event => { event.preventDefault(); try { await api.renameMember(store.state.userId, name.value.trim()); toast('이름을 바꿨습니다'); } catch (error) { report('Account', error); } } }, field('표시 이름', name), make('button', { textContent: '이름 저장' }));
    const passwordForm = make('form', { onsubmit: async event => { event.preventDefault(); try { await api.changePassword(password.value); password.value = ''; toast('비밀번호를 바꿨습니다'); } catch (error) { report('Account', error); } } }, field(`새 비밀번호 (${PASSWORD_MIN}자 이상)`, password), make('button', { textContent: '비밀번호 변경' }));
    open(make('h2', { textContent: '내 정보' }), make('p', { textContent: '역할: ' + role }), nameForm, passwordForm,
      make('div', { className: 'actions' }, closeButton(), make('button', { type: 'button', textContent: '로그아웃', onclick: async () => { TRPG.sheet.saveAll(); dialog.close(); try { await api.signOut(); } catch (error) { report('Account', error); } } })));
  }

  // 키퍼용 설정과 참가자 역할 창을 연다
  function admin() {
    const { settings, profiles, userId } = store.state, name = make('input', { value: settings.campaign_name, maxLength: 60, required: true }), open_ = make('input', { type: 'checkbox', checked: settings.public_view });
    const form = make('form', { onsubmit: async event => { event.preventDefault(); try { await api.saveSettings({ campaign_name: name.value.trim(), public_view: open_.checked }); toast('설정을 저장했습니다'); } catch (error) { report('Admin', error); } } },
      field('캠페인 이름', name), make('label', { className: 'tick' }, open_, make('span', { textContent: '로그인하지 않은 사람도 링크로 열람 허용' })), make('button', { textContent: '설정 저장' }));
    const members = [...profiles.values()].map(profile => {
      const title = make('input', { value: profile.display_name, maxLength: 30, ariaLabel: '참가자 이름' }), role = make('select', { ariaLabel: profile.display_name + ' 역할', disabled: profile.id === userId || profile.role === 'owner' });
      fillSelect(role, profile.role === 'owner' ? [OWNER_ROLE] : ROLES, profile.role);
      title.onchange = async () => { try { await api.renameMember(profile.id, title.value.trim()); toast('이름을 바꿨습니다'); } catch (error) { title.value = profile.display_name; report('Admin', error); } };
      role.onchange = async () => {
        const before = store.state.profiles.get(profile.id)?.role;
        try { await api.setRole(profile.id, role.value); toast('역할을 바꿨습니다'); } catch (error) { role.value = before; report('Admin', error); }
      };
      return make('div', { className: 'member' }, title, role, !['owner', 'admin'].includes(profile.role) && make('button', { type: 'button', className: 'plain', textContent: '비밀번호 재설정', onclick: async () => { try { showCode(profile.display_name, await api.createReset(profile.id), true); } catch (error) { report('Admin', error); } } }));
    });
    const who = make('input', { id: 'inviteName', required: true, maxLength: 30, placeholder: '예: 민수', autocomplete: 'off' }), as = make('select', { id: 'inviteRole' }), character = make('select', { id: 'inviteCharacter' }), waiting = make('div', { id: 'inviteList' });
    fillSelect(as, [['player', '플레이어'], ['viewer', '열람자']]);
    fillSelect(character, [['', '나중에 정하기'], ...[...store.state.characters.values()].filter(item => !item.owner_id && item.kind !== 'npc').map(item => [item.id, store.characterName(item.id)])]);
    const inviteForm = make('form', { onsubmit: async event => { event.preventDefault(); try { showCode(who.value.trim(), await api.createInvite(who.value.trim(), as.value, as.value === 'player' && character.value || null)); } catch (error) { report('Admin', error); } } },
      field('참가자 이름', who), field('역할', as), field('담당 캐릭터', character), make('button', { textContent: '초대 만들기' }));
    open(make('h2', { textContent: '관리' }), make('h3', { textContent: '참가자 추가' }), make('p', { className: 'cap', textContent: '초대를 받은 사람이 아이디와 비밀번호를 직접 정합니다. 이메일 인증은 없습니다.' }), inviteForm, waiting,
      make('h3', { textContent: '참가자' }), ...members, make('h3', { textContent: '캠페인 설정' }), form, make('div', { className: 'actions' }, closeButton()));
    paintInvites(waiting);
  }
  // 아직 쓰지 않은 초대 목록을 보여 준다
  async function paintInvites(box) {
    try {
      const invites = (await api.loadInvites()).filter(invite => Date.parse(invite.expires_at) > Date.now());
      box.replaceChildren(...invites.map(invite => make('div', { className: 'invite' }, make('span', { textContent: `${invite.display_name} · ${invite.reset_user ? '비밀번호 재설정' : '초대'} 대기 중 (${new Date(invite.expires_at).toLocaleDateString('ko-KR')}까지)` }), make('button', { type: 'button', className: 'plain', textContent: '취소', onclick: async () => { try { await api.cancelInvite(invite.id); paintInvites(box); } catch (error) { report('Admin', error); } } }))));
    } catch (error) { report('Admin', error); }
  }
  // 새 초대 링크를 한 번만 보여 준다. 내 컴퓨터 파일로 열었다면 링크 대신 코드를 준다
  function showCode(name, code, reset = false) {
    const online = location.protocol.startsWith('http'), value = online ? `${location.href.split('#')[0]}#invite=${code}` : code, box = make('input', { id: 'inviteValue', readOnly: true, value });
    open(make('h2', { textContent: `${name}님의 ${reset ? '비밀번호 재설정' : '초대'} ${online ? '링크' : '코드'}` }), make('p', { textContent: `${name}님에게만 보내 주세요. 한 번만 쓸 수 있고 7일 뒤 만료됩니다. 이 창을 닫으면 다시 볼 수 없습니다.` }), box,
      make('div', { className: 'actions' }, make('button', { type: 'button', className: 'plain', textContent: '관리로 돌아가기', onclick: admin }), make('button', { type: 'button', textContent: '복사', onclick: async () => { try { await navigator.clipboard.writeText(value); toast('복사했습니다'); } catch { box.select(); toast('글자를 선택했습니다. Ctrl+C로 복사해 주세요'); } } })));
  }

  // 역할에 맞는 사용법을 보여 준다
  function help() {
    const role = store.isAdmin() ? 'admin' : store.role(), canPlay = role === 'admin' || role === 'player';
    const guides = [
      role === 'admin' && ['캐릭터 준비', '왼쪽 목록 아래의 "플레이어 캐릭터 만들기"로 만들고 담당 플레이어를 정합니다. 플레이어도 자기 캐릭터를 하나씩 직접 만들 수 있습니다. 참가자 초대와 역할 변경은 "관리"에서 합니다.'],
      role === 'admin' && ['진행', '화면 맨 위의 "진행"을 누르면 옆에 열립니다. 파티의 HP와 상시 감지를 한눈에 보고, 적을 추가해 전투 순서를 관리합니다. 숨긴 적과 적의 HP, 키퍼 메모는 플레이어에게 보이지 않습니다.'],
      role === 'admin' && ['룰에 맞춘 도구', '몬스터 도감에서 적을 넣으면 난이도와 공격 버튼이 함께 나옵니다. 상태 이상, 죽음 내성, 집중 DC, 휴식, 단체 판정도 진행 화면에서 처리합니다.'],
      ['글 골라 보기', '채팅 위의 "잡담 빼고"를 누르면 잡담만 숨기고, "이야기", "잡담만", "주사위", "전투·상점"을 누르면 그 종류만 보입니다. 상점에서 사고팔면 채팅에 안내가 저절로 올라옵니다.'],
      canPlay && ['특성과 레벨', '시트의 "특성"에서 클래스 특성을 자세히 보고, 남은 횟수를 세고, 주사위를 굴립니다. "레벨 올리기"를 누르면 HP, 주문 슬롯, 새 특성이 한 번에 들어가고 되돌릴 수도 있습니다.'],
      canPlay && ['주문', '시트의 "주문 추가"에서 고르면 주문 칸이 저절로 채워집니다. 주문 이름 옆의 "설명"을 누르면 바로 설명이 열립니다.'],
      role === 'admin' && ['기습', '전투를 시작하기 전에 "진행 > 전투"의 "기습 판정"을 누르면 은신과 상시 감지를 비교해 기습당한 사람을 정합니다. 명단에서 한 명씩 직접 고를 수도 있습니다. 기습당하면 우선권을 불리하게 굴립니다.'],
      role === 'admin' && ['전투 기록', '차례, 피해, 회복, 상태 변화가 채팅에 자동으로 올라갑니다. 숨긴 적은 나오지 않고, 적의 HP는 숫자, 겉모습("다침", "피투성이"), 숨김 중에서 고를 수 있습니다. "진행 > 전투"에서 끌 수 있습니다.'],
      role === 'admin' && ['등장인물(NPC)', '화면 맨 위의 "인물"에서 이름만 적으면 바로 그 인물로 말할 수 있습니다. "자세히 정하고 만들기"에서 특정 장에서만 쓰는 인물로 정할 수 있고, 외모, 말투, 목적, 전투 수치까지 처음부터 정합니다. 태도와 비밀 메모는 키퍼만 보고, 역할·장소·소개는 모두에게 보입니다. 정체를 숨기면 "알 수 없는 인물"로 나옵니다.'],
      role === 'admin' && ['개인·단체 진행', '왼쪽 목록 위의 "장 만들기"를 누르면 이름과 참가자가 채워진 창이 열립니다. 한 명만 고르면 개인 진행이 됩니다. 참가자와 키퍼만 볼 수 있고, 원하면 모두에게 공개할 수 있습니다.'],
      role === 'admin' && ['장과 소장', '파티가 나뉘어 움직이면 그 장에 들어가 왼쪽의 "소장 만들기"를 누릅니다. 장을 끝내면 소장도 읽기 전용이 되고, 오래된 장과 끝난 장은 "모든 장 보기"에서 찾습니다.'],
      role === 'admin' && ['전투 준비', '"진행 > 전투"에서 파티와 적을 미리 넣고, 우선권을 굴릴지 숫자로 적을지 고릅니다. "위로", "아래로"로 순서를 바꾸고, 전투 중에도 "플레이어 넣기"로 합류시킬 수 있습니다. 쓰러진 적은 플레이어의 전투 막대에서 사라지고 차례를 건너뜁니다.'],
      role === 'admin' && ['능력치표', '적과 NPC의 능력치표를 펼치면 기술, 특성, 행동을 보고 바로 굴립니다. "기술, 행동 추가하고 고치기"로 줄을 원하는 만큼 더할 수 있습니다. 키퍼에게만 보입니다.'],
      role === 'admin' && ['상점과 지도', '"아이템 도감 > 상점 관리"에서 가게를 만들고 "하나 추가"로 물품을 넣거나 "가격으로 한 번에 담기"로 채웁니다. "상점 열고 채팅에 알리기"를 누르면 참가자의 화면이 상점으로 바뀝니다. "지도"에서 사진을 올리고 볼 사람과 공개 여부를 정합니다.'],
      role === 'player' && ['전투 참가', '전투가 진행 중인데 빠져 있다면 위쪽 막대의 "전투 참가 요청"을 누르세요. 키퍼가 수락하면 들어갑니다.'],
      canPlay && ['장비와 상점', '시트의 "장비 관리"에서 물품과 무게를 적습니다. 화면 맨 위의 "아이템 도감"에서 물품 정보를 언제든 볼 수 있습니다. 키퍼가 상점을 열면 채팅의 "상점으로 가기"로 들어가 사고팔고, 산 물품은 자동으로 들어오고 돈이 줄어듭니다.'],
      role === 'admin' && ['비밀 굴림', '주사위 판에서 "비밀 굴림"을 켜면 결과가 키퍼에게만 보입니다.'],
      role === 'player' && ['내 캐릭터', '왼쪽 목록 아래의 "내 캐릭터 만들기"로 한 명을 만들 수 있습니다. 더 필요하면 키퍼에게 부탁해 주세요.'],
      role === 'player' && ['다른 사람 시트', '왼쪽 "다른 캐릭터"를 누르거나, 시트 위의 이름 칸에서 고르면 볼 수 있습니다. 고치는 것은 담당 플레이어와 키퍼만 할 수 있습니다.'],
      canPlay ? ['시트 작성', '종이 시트의 칸에 바로 적으면 자동으로 저장됩니다. 이미 작성한 PDF는 "PDF 불러오기"로 한 번에 넣을 수 있습니다. 능력치 점수와 레벨을 넣으면 파란색 숫자는 자동으로 계산됩니다. 다른 값을 쓰려면 직접 적고, 지우면 자동 계산으로 돌아갑니다.'] : ['보기', '왼쪽 캐릭터 옆의 "시트"를 누르면 채팅 옆에 열립니다. 내용이 바뀌면 바로 보입니다.'],
      canPlay && ['주사위', '입력창 위의 "판정 굴리기"에서 기술, 내성, 무기를 고르면 바로 굴립니다. 키퍼가 판정을 요청하면 글 아래 버튼을 눌러도 됩니다.'],
      ['이야기', canPlay ? '말하는 사람과 종류를 고르고 Enter로 보냅니다. 줄바꿈은 Shift+Enter입니다. 입력창 옆의 "사진"을 누르거나, 사진을 붙여넣거나 끌어다 놓으면 한 번에 4장까지 올릴 수 있습니다. 올린 사진은 그 이야기를 볼 수 있는 사람에게만 보입니다. /r 2d6+3 피해 처럼 입력해도 주사위를 굴립니다.' : '왼쪽에서 이야기를 고르면 진행 중인 내용을 읽을 수 있습니다.'],
      role === 'player' && ['개인 진행', '왼쪽 "개인 진행"의 내 캐릭터를 누르면 키퍼와 둘이서만 진행하는 이야기가 열립니다.'],
      ['등장인물', '화면 맨 위의 "인물"이나 채팅의 사진을 누르면 지금까지 만난 인물의 소개를 볼 수 있습니다.'],
      role === 'admin' && ['글 지우기', '글에 마우스를 올려 "삭제"를 누르거나, 채팅 위의 "글 지우기"로 여러 개를 골라 지웁니다. 채널 전체를 비울 수도 있습니다. 글은 키퍼만 지울 수 있습니다.'],
      ['룰', '화면 맨 위의 "룰"에서 게임 진행, 캐릭터 클래스, 재주, 주문, 마법 물품을 목차로 읽거나 한국어와 영어로 찾습니다. "채팅에 올리기"를 누르면 지금 채널에 설명이 올라갑니다.' + (role === 'admin' ? ' 몬스터 능력치표는 키퍼에게만 보입니다.' : '')],
      !store.state.userId && ['참여', '플레이어라면 키퍼에게 받은 초대 링크로 가입하고, 다음부터는 아이디로 로그인해 주세요.'],
    ].filter(Boolean);
    open(make('h2', { textContent: '사용법' }), ...guides.map(([title, text]) => make('section', { className: 'guide' }, make('h3', { textContent: title }), make('p', { textContent: text }))), make('div', { className: 'actions' }, closeButton('확인')));
  }

  return { open, createHero, confirm, confirmTyped, login, join, account, admin, help };
})();
