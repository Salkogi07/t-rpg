'use strict';
// 무료 룰에는 없고 플레이어 핸드북(2024)에만 있는 것의 이름 목록. 효과 설명은 넣지 않고, 파티가 책을 보고 적은 글(party_notes)을 함께 보여 준다. 한국어 이름은 비공식 번역임
TRPG.bookOnly = (() => {
  const NOTICE = '플레이어 핸드북에만 있는 내용이라 이름만 넣었음. 효과는 파티가 책을 보고 적음.', B = '바드', C = '클레릭', D = '드루이드', P = '팔라딘', R = '레인저', S = '소서러', L = '워록', W = '위저드';
  // [이름, 영문, 레벨, 학파, 클래스]
  const SPELLS = [
    ['칼날 막기', 'Blade Ward', 0, '방호', [B, S, L, W]], ['친구', 'Friends', 0, '환혹', [B, S, L, W]], ['정신 조각', 'Mind Sliver', 0, '환혹', [S, L, W]], ['가시 채찍', 'Thorn Whip', 0, '변환', [D]], ['천둥 손뼉', 'Thunderclap', 0, '방출', [B, D, S, L, W]], ['망자의 종소리', 'Toll the Dead', 0, '사령', [C, L, W]], ['광휘의 말', 'Word of Radiance', 0, '방출', [C]],
    ['아가디스의 갑옷', 'Armor of Agathys', 1, '방호', [L]], ['하다르의 팔', 'Arms of Hadar', 1, '소환', [L]], ['강제 결투', 'Compelled Duel', 1, '환혹', [P]], ['가시 우박', 'Hail of Thorns', 1, '소환', [R]], ['천둥의 강타', 'Thunderous Smite', 1, '방출', [P]], ['마녀의 번개', 'Witch Bolt', 1, '방출', [S, L, W]], ['분노의 강타', 'Wrathful Smite', 1, '사령', [P]],
    ['비전 활력', 'Arcane Vigor', 2, '방호', [S, W]], ['짐승의 감각', 'Beast Sense', 2, '예지', [D, R]], ['단검 구름', 'Cloud of Daggers', 2, '소환', [B, S, L, W]], ['화살 경계선', 'Cordon of Arrows', 2, '변환', [R]], ['광기의 왕관', 'Crown of Madness', 2, '환혹', [B, S, L, W]], ['짐승 영 소환', 'Summon Beast', 2, '소환', [D, R]],
    ['활력의 오라', 'Aura of Vitality', 3, '방호', [C, D, P]], ['눈부신 강타', 'Blinding Smite', 3, '방출', [P]], ['일제 사격 소환', 'Conjure Barrage', 3, '소환', [R]], ['성전사의 망토', "Crusader's Mantle", 3, '방출', [P]], ['정령의 무기', 'Elemental Weapon', 3, '변환', [D, P, R]], ['가사 상태', 'Feign Death', 3, '사령', [B, C, D, W]], ['하다르의 굶주림', 'Hunger of Hadar', 3, '소환', [L]], ['번개 화살', 'Lightning Arrow', 3, '변환', [R]], ['요정 영 소환', 'Summon Fey', 3, '소환', [D, R, L, W]], ['언데드 영 소환', 'Summon Undead', 3, '사령', [L, W]],
    ['정화의 오라', 'Aura of Purity', 4, '방호', [C, P]], ['달빛의 샘', 'Fount of Moonlight', 4, '방출', [B, D]], ['움켜쥐는 덩굴', 'Grasping Vine', 4, '소환', [D, R]], ['비틀거리는 강타', 'Staggering Smite', 4, '환혹', [P]], ['이형 영 소환', 'Summon Aberration', 4, '소환', [L, W]], ['구조체 영 소환', 'Summon Construct', 4, '소환', [W]], ['정령 영 소환', 'Summon Elemental', 4, '소환', [D, R, W]],
    ['추방의 강타', 'Banishing Smite', 5, '소환', [P]], ['힘의 원', 'Circle of Power', 5, '방호', [C, P, W]], ['화살비 소환', 'Conjure Volley', 5, '소환', [R]], ['파괴의 파도', 'Destructive Wave', 5, '방출', [P]], ['잘라지의 광휘 폭풍', "Jallarzi's Storm of Radiance", 5, '방출', [L, W]], ['강철 바람 일격', 'Steel Wind Strike', 5, '소환', [R, W]], ['천상체 영 소환', 'Summon Celestial', 5, '소환', [C, P]], ['신속한 화살통', 'Swift Quiver', 5, '변환', [R]], ['시냅스 폭음', 'Synaptic Static', 5, '환혹', [B, S, L, W]], ['욜란데의 위엄', "Yolande's Regal Presence", 5, '환혹', [B, W]],
    ['비전 관문', 'Arcane Gate', 6, '소환', [S, L, W]], ['악마 영 소환', 'Summon Fiend', 6, '소환', [L, W]], ['타샤의 끓는 가마솥', "Tasha's Bubbling Cauldron", 6, '소환', [L, W]], ['권능의 말: 강화', 'Power Word Fortify', 7, '환혹', [B, C]], ['정신감응', 'Telepathy', 8, '예지', [W]],
  ];
  // 룰의 장마다 더할 항목: 장 번호 → [이름, 영문]
  const ENTRIES = {
    'feats-origin': [['제작자', 'Crafter'], ['치유사', 'Healer'], ['행운아', 'Lucky'], ['음악가', 'Musician'], ['선술집 싸움꾼', 'Tavern Brawler'], ['강인함', 'Tough']],
    'feats-general': [['배우', 'Actor'], ['운동선수', 'Athlete'], ['돌격꾼', 'Charger'], ['요리사', 'Chef'], ['쇠뇌 전문가', 'Crossbow Expert'], ['분쇄자', 'Crusher'], ['방어 결투가', 'Defensive Duelist'], ['쌍수 전사', 'Dual Wielder'], ['끈질김', 'Durable'], ['원소 숙련자', 'Elemental Adept'], ['요정의 손길', 'Fey Touched'], ['대형 무기의 대가', 'Great Weapon Master'], ['중장 훈련', 'Heavily Armored'], ['중장의 대가', 'Heavy Armor Master'], ['고무하는 지도자', 'Inspiring Leader'], ['날카로운 정신', 'Keen Mind'], ['경장 훈련', 'Lightly Armored'], ['마법사 살해자', 'Mage Slayer'], ['군용 무기 훈련', 'Martial Weapon Training'], ['평장의 대가', 'Medium Armor Master'], ['평장 훈련', 'Moderately Armored'], ['기마 전투가', 'Mounted Combatant'], ['관찰력', 'Observant'], ['꿰뚫는 자', 'Piercer'], ['독 제조가', 'Poisoner'], ['장병기의 대가', 'Polearm Master'], ['회복력', 'Resilient'], ['의식 시전자', 'Ritual Caster'], ['파수꾼', 'Sentinel'], ['그림자의 손길', 'Shadow Touched'], ['명사수', 'Sharpshooter'], ['방패의 대가', 'Shield Master'], ['기술 전문가', 'Skill Expert'], ['잠행꾼', 'Skulker'], ['베는 자', 'Slasher'], ['재빠름', 'Speedy'], ['주문 저격수', 'Spell Sniper'], ['염동력자', 'Telekinetic'], ['정신감응자', 'Telepathic'], ['전투 시전자', 'War Caster'], ['무기의 대가', 'Weapon Master']],
    'feats-style': [['맹목 전투', 'Blind Fighting'], ['결투', 'Dueling'], ['가로막기', 'Interception'], ['보호', 'Protection'], ['투척 무기 전투', 'Thrown Weapon Fighting'], ['맨손 전투', 'Unarmed Fighting']],
    'feats-epic': [['에너지 저항의 은혜', 'Boon of Energy Resistance'], ['강건함의 은혜', 'Boon of Fortitude'], ['회복의 은혜', 'Boon of Recovery'], ['기술의 은혜', 'Boon of Skill'], ['속도의 은혜', 'Boon of Speed']],
    backgrounds: [['장인', 'Artisan'], ['사기꾼', 'Charlatan'], ['연예인', 'Entertainer'], ['농부', 'Farmer'], ['경비병', 'Guard'], ['길잡이', 'Guide'], ['은둔자', 'Hermit'], ['상인', 'Merchant'], ['귀족', 'Noble'], ['선원', 'Sailor'], ['필경사', 'Scribe'], ['방랑자', 'Wayfarer']],
  };
  const SPECIES = [['아시마르', 'Aasimar']];
  let merged = false;

  // 불러온 룰 자료에 이름을 더한다. 여러 화면이 불러도 한 번만 더한다
  function merge() {
    if (merged || !TRPG.spells || !TRPG.characterRules || !TRPG.subclasses) return; merged = true;
    const entry = (kind, [name, english]) => [name, NOTICE, english, { bookOnly: true, noteKey: `${kind}/${english}` }], kindOf = id => id === 'backgrounds' ? 'background' : 'feat';
    TRPG.spells.push(...SPELLS.map(([name, english, level, school, classes]) => ({ name, english, level, school, classes, time: '', range: '', components: '', duration: '', text: NOTICE, upgrade: '', bookOnly: true })));
    for (const [id, rows] of Object.entries(ENTRIES)) TRPG.characterRules.find(chapter => chapter.id === id).items.push(...rows.map(row => entry(kindOf(id), row)));
    // 클래스마다 고를 수 있는 서브클래스를 룰에서도 찾을 수 있게 한다
    for (const [english, [free, ...others]] of Object.entries(TRPG.subclasses)) { const chapter = TRPG.characterRules.find(({ id }) => id === 'class-' + english.toLowerCase()); chapter.items.push(['서브클래스 종류', { head: ['이름', '영문', '설명'], rows: [[free[0], free[1], '위에 있음'], ...others.map(([name, original]) => [name, original, '파티가 적음'])] }, english + ' subclass']); const levels = [...new Set(TRPG.characterClasses.find(info => info.english === english).features.filter(({ subclass }) => subclass).map(({ level }) => level))]; chapter.items.push(...others.flatMap(([name, original]) => levels.map(level => [`${name} ${level}레벨 특성`, NOTICE, `${original} ${english} 서브클래스`, { bookOnly: true, noteKey: `subclass/${original}/${level}` }]))); }
    const lastSpecies = TRPG.characterRules.findLastIndex(({ id }) => id.startsWith('species-'));
    TRPG.characterRules.splice(lastSpecies + 1, 0, ...SPECIES.map(([name, english]) => ({ id: 'species-' + english.toLowerCase(), group: 'origins', name, items: [['기본', NOTICE, english], entry('species', [`${name} 특성`, english])] })));
  }
  return { NOTICE, merge };
})();
