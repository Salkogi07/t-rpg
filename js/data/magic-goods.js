'use strict';
// 마법 물품과 독을 아이템 도감에 넣는다. 마법 물품의 설명은 magic-items.js 한 곳에만 두고, 여기서는 값과 종류만 정한다
// 값은 SRD 5.2.1(CC-BY-4.0)의 등급별 값을 따른다. 소모품은 절반이고, 바탕이 되는 무기와 갑옷의 값을 더한다
(() => {
  const { catalog, magicItems } = TRPG, GOLD = 100;
  const KIND_GROUPS = { 물약: 'potion', 반지: 'ring', 막대: 'magicRod', 두루마리: 'scroll', 지팡이: 'magicStaff', 마법봉: 'magicWand', 무기: 'magicWeapon', 갑옷: 'magicArmor', '신비한 물건': 'wondrous' };
  const RARITY_GOLD = { 일반: 100, 고급: 400, 희귀: 4000, '매우 희귀': 40000, 전설: 200000 };
  // 한 번 쓰면 없어지는 물품. 물약은 모두 소모품이므로 적지 않는다
  const CONSUMABLES = new Set(['Ammunition of Slaying', 'Bead of Force', 'Bead of Nourishment', 'Candle of Invocation', 'Dust of Disappearance', 'Dust of Dryness', 'Dust of Sneezing and Choking', 'Elemental Gem', 'Feather Token', 'Manual of Golems', 'Marvelous Pigments', 'Sovereign Glue', 'Universal Solvent', 'Ammunition, +1, +2, or +3']);
  // 바탕 물품이 하나로 정해진 무기와 갑옷. 값과 무게를 더한다
  const BASE_ITEMS = {
    'Animated Shield': 'shield', 'Arrow-Catching Shield': 'shield', 'Sentinel Shield': 'shield', 'Shield, +1, +2, or +3': 'shield', 'Shield of Missile Attraction': 'shield', 'Shield of the Cavalier': 'shield', 'Spellguard Shield': 'shield', 'Armor of Invulnerability': 'plate-armor', 'Dragon Scale Mail': 'scale-mail', 'Glamoured Studded Leather': 'studded-leather-armor',
    'Dagger of Venom': 'dagger', 'Dwarven Thrower': 'warhammer', 'Javelin of Lightning': 'javelin', 'Mace of Disruption': 'mace', 'Mace of Smiting': 'mace', 'Mace of Terror': 'mace', 'Quarterstaff of the Acrobat': 'quarterstaff', 'Scimitar of Speed': 'scimitar', 'Sun Blade': 'longsword', 'Thunderous Greatclub': 'greatclub', 'Trident of Fish Command': 'trident',
  };
  // 원문에 무게가 적힌 물품만 적는다
  const WEIGHTS = { 'Bag of Holding': 5, 'Chime of Opening': 1, 'Decanter of Endless Water': 2, 'Handy Haversack': 5, 'Iron Bands': 1, 'Mirror of Life Trapping': 50 };
  const giants = (item, rarities) => [['언덕', 'Hill', 21], ['서리와 돌', 'Frost or Stone', 23], ['불', 'Fire', 25], ['구름', 'Cloud', 27], ['폭풍', 'Storm', 29]].map(([name, english, score], index) => [`${name} 거인 힘의 ${item === 'Belt' ? '허리띠' : '물약'}`, `${item} of ${english} Giant Strength`, rarities[index], `${item === 'Belt' ? '차고 있는' : '1시간'} 동안 근력이 ${score}이 됨. 이미 ${score} 이상이면 효과 없음.`]);
  const bonuses = (name, english, rarities, text) => rarities.map((rarity, index) => [`${name} +${index + 1}`, `${english} +${index + 1}`, rarity, text(index + 1)]);
  const statue = (name, english, rarity, text) => [`신비한 조각상: ${name}`, `Figurine of Wondrous Power (${english})`, rarity, `마법 행동으로 60피트까지 던지면 살아 움직이며 명령을 따름. ${text}`];
  const stone = (name, english, rarity, text) => [`이운 스톤: ${name}`, `Ioun Stone (${english})`, rarity, `머리 주위를 도는 동안 ${text}`];
  const token = (name, english, rarity, text) => [`깃털 징표: ${name}`, `Feather Token (${english})`, rarity, `1회용. ${text}`];
  const horn = (name, english, rarity, text) => [`발할라의 뿔나팔: ${name}`, `Horn of Valhalla (${english})`, rarity, `전사의 영혼(버서커)을 1시간 부름. ${text} 7일마다 1회.`];
  const scroll = (level, rarity, gold, save, hit) => [`주문 두루마리 (${level}레벨)`, `Spell Scroll Level ${level}`, rarity, `내 클래스 목록의 ${level}레벨 주문 하나를 재료 없이 시전하고 사라짐. 내성 DC ${save}, 주문 명중 +${hit}. 시전할 수 없는 레벨이면 시전 능력 판정 DC ${10 + level}.`, gold];
  // 등급이 여러 개인 물품을 종류마다 나눈다: [이름, 영문, 등급, 설명, 값(금화)]
  const VARIANTS = {
    'Ammunition, +1, +2, or +3': bonuses('탄약', 'Ammunition', ['고급', '희귀', '매우 희귀'], bonus => `1발. 명중과 피해에 +${bonus}. 맞히면 마법이 사라짐.`),
    'Armor, +1, +2, or +3': bonuses('갑옷', 'Armor', ['희귀', '매우 희귀', '전설'], bonus => `방어도 +${bonus}.`),
    'Shield, +1, +2, or +3': bonuses('방패', 'Shield', ['고급', '희귀', '매우 희귀'], bonus => `방패의 방어도에 +${bonus}를 더함.`),
    'Weapon, +1, +2, or +3': bonuses('무기', 'Weapon', ['고급', '희귀', '매우 희귀'], bonus => `명중과 피해에 +${bonus}.`),
    'Wand of the War Mage, +1, +2, or +3': bonuses('전쟁 마법사의 마법봉', 'Wand of the War Mage', ['고급', '희귀', '매우 희귀'], bonus => `주문 명중에 +${bonus}. 주문 공격이 절반 엄폐를 무시.`),
    'Belt of Giant Strength': giants('Belt', ['희귀', '매우 희귀', '매우 희귀', '전설', '전설']),
    'Potion of Giant Strength': giants('Potion', ['고급', '희귀', '희귀', '매우 희귀', '전설']),
    // 가장 낮은 치유 물약은 장비 표의 물품과 같으므로 여기에 다시 넣지 않는다
    'Potions of Healing': [['상급 치유 물약', 'Potion of Greater Healing', '고급', '추가 행동으로 마시거나 5피트 안의 크리처에게 먹임. 4d4+4 회복.'], ['우수 치유 물약', 'Potion of Superior Healing', '희귀', '추가 행동으로 마시거나 5피트 안의 크리처에게 먹임. 8d4+8 회복.'], ['최상급 치유 물약', 'Potion of Supreme Healing', '매우 희귀', '추가 행동으로 마시거나 5피트 안의 크리처에게 먹임. 10d4+20 회복.']],
    // 두루마리의 값은 옮겨 적는 비용의 두 배다. 소마법과 1레벨은 장비 표에 있다
    'Spell Scroll': [scroll(2, '고급', 200, 13, 5), scroll(3, '고급', 300, 15, 7), scroll(4, '희귀', 2000, 15, 7), scroll(5, '희귀', 3000, 17, 9), scroll(6, '매우 희귀', 20000, 17, 9), scroll(7, '매우 희귀', 25000, 18, 10), scroll(8, '매우 희귀', 30000, 18, 10), scroll(9, '전설', 100000, 19, 11)],
    'Feather Token': [token('닻', 'Anchor', '고급', '배를 24시간 동안 움직이지 못하게 고정함.'), token('새', 'Bird', '희귀', '거대한 새가 나와 짐 500파운드까지 싣고 하루 144마일을 남. 공격은 하지 못함.'), token('부채', 'Fan', '고급', '큰 부채가 바람을 일으켜 배의 속도를 8시간 동안 시속 5마일 올림.'), token('백조 배', 'Swan Boat', '희귀', '넓은 물 위에 길이 50피트의 스스로 가는 배가 24시간 동안 생김.'), token('나무', 'Tree', '고급', '야외의 빈 땅에 높이 60피트의 참나무가 자라남.'), token('채찍', 'Whip', '희귀', '떠다니는 채찍이 생김. 추가 행동으로 채찍의 10피트 안을 공격함. 명중 +9, 역장 1d6+5.')],
    'Figurine of Wondrous Power': [statue('청동 그리폰', 'Bronze Griffon', '희귀', '6시간 동안 그리폰이 됨. 쓰고 나면 5일 쉼.'), statue('흑단 파리', 'Ebony Fly', '희귀', '12시간 동안 탈 수 있는 거대 파리가 됨. 쓰고 나면 2일 쉼.'), statue('황금 사자 한 쌍', 'Golden Lions', '희귀', '각각 1시간 동안 사자가 됨. 쓰고 나면 7일 쉼.'), statue('상아 염소 셋', 'Ivory Goats', '희귀', '공포, 여행, 고생의 염소가 저마다 다른 힘을 지님.'), statue('대리석 코끼리', 'Marble Elephant', '희귀', '24시간 동안 코끼리가 됨. 쓰고 나면 7일 쉼.'), statue('흑요석 말', 'Obsidian Steed', '매우 희귀', '24시간 동안 나이트메어가 됨. 10% 확률로 명령을 듣지 않음. 쓰고 나면 5일 쉼.'), statue('오닉스 개', 'Onyx Dog', '희귀', '6시간 동안 말할 줄 알고 맹안시야 60피트를 지닌 마스티프가 됨. 쓰고 나면 7일 쉼.'), statue('사문석 부엉이', 'Serpentine Owl', '희귀', '8시간 동안 나와 정신으로 대화하는 거대 부엉이가 됨. 쓰고 나면 2일 쉼.'), statue('은 까마귀', 'Silver Raven', '고급', '12시간 동안 까마귀가 되고, 그동안 동물 전령을 시전해 줄 수 있음. 쓰고 나면 2일 쉼.')],
    'Horn of Valhalla': [horn('은', 'Silver', '희귀', '2명.'), horn('황동', 'Brass', '희귀', '3명. 단순 무기에 숙련되지 않았으면 나를 공격함.'), horn('청동', 'Bronze', '매우 희귀', '4명. 평장 훈련이 없으면 나를 공격함.'), horn('철', 'Iron', '전설', '5명. 군용 무기에 숙련되지 않았으면 나를 공격함.')],
    'Ioun Stone': [stone('흡수', 'Absorption', '매우 희귀', '반응행동으로 4레벨 이하 주문을 없앰. 합쳐서 20레벨을 없애면 힘을 잃음.'), stone('민첩', 'Agility', '매우 희귀', '민첩 +2(최대 20).'), stone('인식', 'Awareness', '희귀', '우선권과 지혜(감지) 판정에 유리.'), stone('인내', 'Fortitude', '매우 희귀', '건강 +2(최대 20).'), stone('상급 흡수', 'Greater Absorption', '전설', '반응행동으로 8레벨 이하 주문을 없앰. 합쳐서 20레벨을 없애면 힘을 잃음.'), stone('통찰', 'Insight', '매우 희귀', '지혜 +2(최대 20).'), stone('지성', 'Intellect', '매우 희귀', '지능 +2(최대 20).'), stone('통솔', 'Leadership', '매우 희귀', '매력 +2(최대 20).'), stone('숙달', 'Mastery', '전설', '숙련 보너스 +1.'), stone('보호', 'Protection', '희귀', '방어도 +1.'), stone('재생', 'Regeneration', '전설', 'HP가 1 이상이면 한 시간마다 HP 15 회복.'), stone('비축', 'Reserve', '희귀', '주문을 합쳐서 4레벨까지 담아 두었다가 씀.'), stone('힘', 'Strength', '매우 희귀', '근력 +2(최대 20).'), stone('양식', 'Sustenance', '희귀', '먹고 마시지 않아도 됨.')],
  };

  // 마법 물품 하나를 도감 물품으로 바꾼다. 값을 매길 수 없는 물품은 priceless로 표시한다
  function toGoods(item, [name, english, rarity, text, gold] = [item.name, item.english, item.rarity, item.text]) {
    const base = catalog.find(BASE_ITEMS[item.english]), isGear = item.kind === '무기' || item.kind === '갑옷', isAmmo = /^Ammunition/.test(item.english), isUsedUp = item.kind === '물약' || CONSUMABLES.has(item.english), value = gold ?? (RARITY_GOLD[rarity] ?? 0) / (isUsedUp ? 2 : 1);
    return catalog.entry('magic', KIND_GROUPS[item.kind], name, english, value * GOLD + (base?.price ?? 0), WEIGHTS[item.english] ?? base?.weight ?? (/Healing$/.test(english) ? 0.5 : 0), { detailKey: item.english, priceless: !value, facts: [['등급', rarity], ['조율', item.attunement.replace(/^조율 /, '') || '필요 없음']], text: text + (isGear && !base && !isAmmo ? ' 값은 마법 값만 적은 것이라, 바탕이 되는 무기나 갑옷의 값과 무게는 따로 더함.' : '') });
  }

  // [이름, 영문, 종류, 값(금화), 건강 내성 DC, 효과]
  const poisons = [
    ['암살자의 피', "Assassin's Blood", '섭취', 150, 10, '실패하면 독 1d12와 24시간 중독. 성공하면 절반 피해만.'], ['오더 연기', 'Burnt Othur Fumes', '흡입', 500, 13, '실패하면 독 3d6. 차례 시작마다 다시 굴려 실패하면 1d6, 3번 성공하면 끝.'], ['벌레 점액', 'Crawler Mucus', '접촉', 200, 13, '실패하면 1분 동안 중독과 마비. 차례 끝마다 다시 굴림.'], ['에테르 정수', 'Essence of Ether', '흡입', 300, 15, '실패하면 8시간 중독과 무의식. 피해를 받거나 흔들면 깸.'], ['맬리스', 'Malice', '흡입', 250, 15, '실패하면 1시간 중독과 장님.'],
    ['자정의 눈물', 'Midnight Tears', '섭취', 1500, 17, '자정이 되면 독 9d6, 성공하면 절반. 그 전에 중독을 없애면 효과 없음.'], ['태깃 기름', 'Oil of Taggit', '접촉', 400, 13, '실패하면 24시간 중독과 무의식. 피해를 받으면 깸.'], ['창백한 팅크', 'Pale Tincture', '섭취', 250, 16, '실패하면 독 1d6과 중독. 24시간마다 다시 굴리고, 이 피해는 중독된 동안 회복되지 않음. 7번 성공하면 끝.'], ['보라 벌레 독', 'Purple Worm Poison', '상처', 2000, 21, '독 10d6, 성공하면 절반.'], ['뱀독', 'Serpent Venom', '상처', 200, 11, '독 3d6, 성공하면 절반.'],
    ['거미 침', "Spider's Sting", '상처', 200, 13, '실패하면 1시간 중독. 5 이상 차이로 실패하면 무의식까지.'], ['토퍼', 'Torpor', '섭취', 600, 15, '실패하면 4d6시간 중독과 속도 절반.'], ['진실의 약', 'Truth Serum', '섭취', 150, 11, '실패하면 1시간 중독, 그동안 일부러 거짓말을 할 수 없음.'], ['와이번 독', 'Wyvern Poison', '상처', 1200, 14, '독 7d6, 성공하면 절반.'],
  ].map(([name, english, kind, gold, dc, text]) => catalog.entry('gear', 'poison', name, english, gold * GOLD, 0, { facts: [['종류', kind], ['건강 내성', `DC ${dc}`]], text: `1회분. ${text}` }));

  catalog.add([...poisons, ...magicItems.flatMap(item => VARIANTS[item.english]?.map(variant => toGoods(item, variant)) ?? [toGoods(item)])]);
})();
