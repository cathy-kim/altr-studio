import { describe, expect, test } from 'vitest';
import { lintPack, MAX_PERSONA_PROHIBITIONS, pathIssues, PLACEHOLDER_MARK, prohibitionCount, publishIssues } from './lint.ts';
import { CharacterSchema, PackManifestSchema, SceneSchema, type AssetInfo, type Pack } from '@brnd-corp/altr-pack';

/** 견본 이야기 팩(비 오는 날의 책방). */
function seoha(): Pack {
  return {
    manifest: PackManifestSchema.parse({
      id: 'seoha', version: '0.1.0', name: '비 오는 날의 책방', kind: 'story', creator: 'opencharacter',
      rating: 'all', price: 0, license: 'CC-BY-4.0', recommendedProviders: ['chatgpt', 'grok', 'claude'],
    }),
    characters: [{
      id: 'seoha', name: '서하',
      persona: '조선 후기 한양에서 작은 책방을 꾸리는 주인. 말수가 적지만 다정하고, 손님이 찾는 책을 말없이 먼저 꺼내 놓는다.',
      speech: '차분한 존댓말. 문장이 짧다. 감정을 직접 말하기보다 행동으로 드러낸다.',
      greeting: '*빗소리가 처마를 두드린다. 서하가 읽던 책에서 눈을 들어 문 쪽을 본다.* 어서 오십시오.',
      examples: [{ user: '여기는 무슨 책을 파나요?', character: '*선반을 손끝으로 가리킨다.* 소설이 많습니다. 찾으시는 것이 있으면 말씀하십시오.' }],
    }],
    lore: [
      { id: 'hanyang', keys: ['한양', '도성'], content: '한양은 도성 안팎으로 장이 서고, 세책점에서 소설을 빌려 읽는 일이 유행이다.' },
      { id: 'bookshop', keys: ['책방', '세책'], content: '서하의 책방은 운종가 뒷골목에 있다. 책을 팔기도 하고 빌려주기도 한다.' },
    ],
    story: {
      variables: [{ id: 'affinity', label: '호감도', initial: 0, min: 0, max: 100 }],
      episodes: [
        { id: 'rain', title: '비를 피하다', goal: '손님이 비를 피해 책방에 머물며 서하와 처음 이야기를 나눈다.', advanceWhen: '손님이 책 한 권을 빌리거나 사기로 한다.' },
        { id: 'return', title: '다시 찾은 책방', goal: '손님이 책을 돌려주러 다시 찾아온다.', advanceWhen: '손님이 서하에게 자기 이야기를 들려준다.' },
      ],
    },
  };
}

/** 경고가 하나도 없는 팩. 한 항목씩 망가뜨려 경고를 하나씩 유발한다. */
function good(): { pack: Pack; assets: AssetInfo[] } {
  const pack = seoha();
  const character = pack.characters[0];
  if (!character) throw new Error('no character');
  character.persona = '가'.repeat(200);
  character.speech = '나'.repeat(40);
  pack.manifest.cover = 'assets/cover.png';
  return { pack, assets: [{ path: 'assets/cover.png', bytes: 1000, width: 600, height: 800, format: 'png' }] };
}

const MB = 1024 * 1024;

const expressions = {
  calm: 'assets/calm.webp', smile: 'assets/smile.webp', sad: 'assets/sad.webp',
  angry: 'assets/angry.webp', shy: 'assets/shy.webp', surprise: 'assets/surprise.webp',
};
const scene = { id: 'shop', title: '책방', header: '책방 문이 열린다.', cast: ['seoha'], background: 'assets/shop.webp' };

describe('optional pack images', () => {
  const character = seoha().characters[0]!;

  test('preserves the six expressions and background, and accepts older packs without them', () => {
    expect(CharacterSchema.parse(character)).toEqual(character);
    expect(CharacterSchema.parse({ ...character, expressions }).expressions).toEqual(expressions);
    expect(SceneSchema.parse(scene)).toEqual(scene);
    expect(SceneSchema.safeParse({ ...scene, background: undefined }).success).toBe(true);
  });

  test('requires exactly the six expression names when supplied', () => {
    for (const invalid of [{ calm: expressions.calm }, { ...expressions, bored: expressions.calm }]) {
      expect(CharacterSchema.safeParse({ ...character, expressions: invalid }).success).toBe(false);
    }
  });

  test.each(['../x.webp', '/x.webp', 'C:/x.webp', 'assets/../x.webp', 'assets/dir\\x.webp', 'other/x.webp', 'assets/sub/x.webp'])(
    'rejects an image path outside the pack asset layout: %s', (path) => {
      expect(CharacterSchema.safeParse({ ...character, expressions: { ...expressions, sad: path } }).success).toBe(false);
      expect(SceneSchema.safeParse({ ...scene, background: path }).success).toBe(false);
    },
  );

  test('an image book entry whose file is not in the pack is reported', () => {
    const { pack, assets } = good();
    pack.images = [{ label: '책방 안', file: 'assets/shop.webp', when: '책방 안에 들어왔을 때' }];
    expect(paths(lintPack(pack, assets))).toEqual(['images.yaml:0.file']);
    expect(lintPack(pack, [...assets, { path: 'assets/shop.webp', bytes: 10, format: 'webp' }])).toEqual([]);
  });

  test('reports each missing image at its field and accepts files in the pack', () => {
    const { pack, assets } = good();
    pack.characters[0]!.expressions = expressions;
    pack.story!.scenes = [scene];
    for (const path of Object.values(expressions)) assets.push({ path, bytes: 10, format: 'webp' });
    expect(paths(lintPack(pack, assets))).toEqual(['story/episodes.yaml:scenes.0.background']);
    assets.push({ path: scene.background, bytes: 10, format: 'webp' });
    expect(lintPack(pack, assets)).toEqual([]);
    expect(paths(lintPack(pack, assets.filter((asset) => asset.path !== expressions.shy)))).toEqual([
      'character.yaml:characters.0.expressions.shy',
    ]);
  });
});

function paths(issues: Array<{ file: string; path: string }>): string[] {
  return issues.map((i) => `${i.file}:${i.path}`);
}

describe('lintPack', () => {
  test('the seoha example warns about its short persona only (speech is exactly 40)', () => {
    expect(paths(lintPack(seoha(), []))).toEqual(['character.yaml:characters.0.persona']);
  });

  test('a pack that meets every threshold has no warnings', () => {
    const { pack, assets } = good();
    expect(lintPack(pack, assets)).toEqual([]);
  });

  const cases: Array<[string, (p: Pack, a: AssetInfo[]) => void, string]> = [
    ['short greeting', (p) => { p.characters[0]!.greeting = '어서 오십시오.'; }, 'character.yaml:characters.0.greeting'],
    ['blank greeting', (p) => { p.characters[0]!.greeting = '   '; }, 'character.yaml:characters.0.greeting'],
    ['short speech', (p) => { p.characters[0]!.speech = '차분한 존댓말.'; }, 'character.yaml:characters.0.speech'],
    ['no examples', (p) => { p.characters[0]!.examples = []; }, 'character.yaml:characters.0.examples'],
    ['duplicate lore key', (p) => { p.lore[1]!.keys = ['한양', '책방']; }, 'lorebook:bookshop.keys'],
    ['one-letter lore key', (p) => { p.lore[0]!.keys = ['책', '도성']; }, 'lorebook:hanyang.keys'],
    ['single episode', (p) => { p.story!.episodes = p.story!.episodes.slice(0, 1); }, 'story/episodes.yaml:episodes'],
    ['short advanceWhen', (p) => { p.story!.episodes[0]!.advanceWhen = '책을 빌린다'; }, 'story/episodes.yaml:episodes.0.advanceWhen'],
    ['initial out of range', (p) => { p.story!.variables[0]!.initial = 101; }, 'story/episodes.yaml:variables.0.initial'],
    ['unknown image format', (_p, a) => { a.push({ path: 'assets/x.gif', bytes: 10, format: 'other' }); }, 'assets/x.gif:'],
    ['image over 5MB', (_p, a) => { a.push({ path: 'assets/big.png', bytes: 5 * MB + 1, width: 10, height: 10, format: 'png' }); }, 'assets/big.png:'],
    ['cover far from 3:4', (_p, a) => { a[0]!.width = 800; a[0]!.height = 800; }, 'pack.json:cover'],
    ['pack over 50MB', (_p, a) => { for (let i = 0; i < 11; i += 1) a.push({ path: `assets/p${i}.png`, bytes: 5 * MB, width: 3, height: 4, format: 'png' }); }, 'pack.json:'],
    ['placeholder mark left in a field', (p) => { p.lore[0]!.content = `${PLACEHOLDER_MARK} 세계 설명을 쓰세요`; }, 'lorebook:hanyang.content'],
  ];
  for (const [name, mutate, expected] of cases) {
    test(`warns: ${name}`, () => {
      const { pack, assets } = good();
      mutate(pack, assets);
      expect(paths(lintPack(pack, assets))).toEqual([expected]);
    });
  }

  test('cover within 10% of 3:4 does not warn', () => {
    const { pack, assets } = good();
    assets[0]!.width = 640;
    expect(lintPack(pack, assets)).toEqual([]);
  });

  test('a placeholder mark in the manifest is found too', () => {
    const { pack, assets } = good();
    pack.manifest.tagline = `${PLACEHOLDER_MARK} 한 줄 소개`;
    expect(paths(lintPack(pack, assets))).toEqual(['pack.json:tagline']);
  });
});

describe('persona prohibitions', () => {
  const filler = '가'.repeat(200) + '. ';

  test.each([
    ['ko', '먼저 사과하지 않는다. 절대 눈을 피하지 않는다. 부탁은 금지다. 약한 모습을 보여서는 안 된다.'],
    ['ja', '自分からは謝らない。決して目をそらさない。頼みごとは禁止。弱みを見せてはいけない。泣いたりしない。'],
    ['en', 'She never apologizes first. She does not look away. Don’t ask her for favors. She must not show weakness.'],
  ])('%s persona with more than the allowed prohibitions warns once', (_locale, persona) => {
    const { pack, assets } = good();
    pack.characters[0]!.persona = filler + persona;
    expect(prohibitionCount(persona)).toBeGreaterThan(MAX_PERSONA_PROHIBITIONS);
    expect(paths(lintPack(pack, assets))).toEqual(['character.yaml:characters.0.persona']);
  });

  test('a persona at the limit, or one written as actions, stays clean', () => {
    const { pack, assets } = good();
    pack.characters[0]!.persona = filler + '먼저 사과하지 않는다. 절대 눈을 피하지 않는다. 부탁은 금지다. 손님이 찾는 책을 말없이 먼저 꺼내 놓는다.';
    expect(prohibitionCount(pack.characters[0]!.persona)).toBe(MAX_PERSONA_PROHIBITIONS);
    expect(lintPack(pack, assets)).toEqual([]);
  });

  test('several negations in one sentence count once, and line breaks split sentences', () => {
    expect(prohibitionCount('절대 울지 않는다, 절대 빌지 않는다.')).toBe(1);
    expect(prohibitionCount('never lies\nnever begs')).toBe(2);
    expect(prohibitionCount('The innkeeper pours first and asks later.')).toBe(0);
  });
});

describe('pathIssues', () => {
  test('cover and portrait paths inside the pack are fine', () => {
    const { pack } = good();
    pack.characters[0]!.portrait = 'assets/seoha.png';
    expect(pathIssues(pack)).toEqual([]);
  });

  test('paths that leave the pack are errors', () => {
    for (const bad of ['../x.png', '/etc/x.png', 'assets/../../x.png', 'C:/x.png', 'assets\\x.png']) {
      const { pack } = good();
      pack.manifest.cover = bad;
      pack.characters[0]!.portrait = bad;
      expect(paths(pathIssues(pack))).toEqual(['pack.json:cover', 'character.yaml:characters.0.portrait']);
    }
  });
});

describe('publishIssues', () => {
  test('a pack with a cover, a license and a known creator passes', () => {
    const { pack, assets } = good();
    expect(publishIssues(pack, assets)).toEqual([]);
  });

  test('the seoha example is rejected for having no cover', () => {
    expect(paths(publishIssues(seoha(), []))).toEqual(['pack.json:cover']);
  });

  test('rating 19 is rejected', () => {
    const { pack, assets } = good();
    pack.manifest.rating = '19';
    expect(paths(publishIssues(pack, assets))).toEqual(['pack.json:rating']);
  });

  test('prices must be 0 or 1,000~100,000 in steps of 100', () => {
    for (const price of [500, 1050, 100_100]) {
      const { pack, assets } = good();
      pack.manifest.price = price;
      expect(paths(publishIssues(pack, assets))).toEqual(['pack.json:price']);
    }
    for (const price of [0, 1000, 1100, 100_000]) {
      const { pack, assets } = good();
      pack.manifest.price = price;
      expect(publishIssues(pack, assets)).toEqual([]);
    }
  });

  test('pack prices accept the three supported currencies in minor units', () => {
    const base = { id: 'ab', version: '1.0.0', name: 'n', kind: 'character', creator: 'c', rating: 'all', price: 0, license: 'MIT' };
    expect(PackManifestSchema.safeParse({ ...base, currency: 'CAD' }).success).toBe(false);
    for (const [currency, price] of [['USD',399], ['JPY',600]] as const) {
      const { pack, assets } = good();
      pack.manifest = PackManifestSchema.parse({...pack.manifest, currency, price});
      expect(publishIssues(pack, assets)).toEqual([]);
    }
    expect(PackManifestSchema.safeParse({ ...base, currency: 'KRW' }).success).toBe(true);
  });

  test('a string signature is a schema error; the object form parses', () => {
    const base = { id: 'ab', version: '1.0.0', name: 'n', kind: 'character', creator: 'c', rating: 'all', price: 0, license: 'MIT' };
    expect(PackManifestSchema.safeParse({ ...base, signature: 'abc' }).success).toBe(false);
    expect(PackManifestSchema.safeParse({ ...base, signature: { alg: 'ed25519', keyId: 'k1', sig: 'c2ln' } }).success).toBe(true);
  });

  test('files must map paths to sha256 tags', () => {
    const base = { id: 'ab', version: '1.0.0', name: 'n', kind: 'character', creator: 'c', rating: 'all', price: 0, license: 'MIT' };
    expect(PackManifestSchema.safeParse({ ...base, files: { 'character.yaml': 'sha256-AAAA' } }).success).toBe(true);
    expect(PackManifestSchema.safeParse({ ...base, files: { 'character.yaml': 'md5-AAAA' } }).success).toBe(false);
  });

  test('creator unknown is rejected', () => {
    const { pack, assets } = good();
    pack.manifest.creator = 'unknown';
    expect(paths(publishIssues(pack, assets))).toEqual(['pack.json:creator']);
  });

  test('a cover that is not among the assets is rejected', () => {
    const { pack } = good();
    expect(paths(publishIssues(pack, []))).toEqual(['pack.json:cover']);
  });

  test('a signature already present is rejected', () => {
    const { pack, assets } = good();
    pack.manifest.signature = { alg: 'ed25519', keyId: 'k', sig: 's' };
    expect(paths(publishIssues(pack, assets))).toEqual(['pack.json:signature']);
  });

  test('a pack over 50MB is rejected', () => {
    const { pack, assets } = good();
    assets.push({ path: 'assets/huge.png', bytes: 50 * MB, width: 3, height: 4, format: 'png' });
    expect(paths(publishIssues(pack, assets))).toEqual(['pack.json:']);
  });
});

describe('episode CG', () => {
  test('an mp4 video asset does not warn as an image', () => {
    const { pack, assets } = good();
    expect(lintPack(pack, [...assets, { path: 'assets/cg-1.mp4', bytes: 8 * MB, format: 'video' }])).toEqual([]);
  });

  test('reports a CG image or video that is not in the pack, and accepts both when present', () => {
    const { pack, assets } = good();
    pack.story!.episodes[0]!.cg = { image: 'assets/cg-1.webp', video: 'assets/cg-1.mp4' };
    expect(lintPack(pack, assets).map(i => i.path)).toEqual(['episodes.0.cg.image', 'episodes.0.cg.video']);
    const withImage = [...assets, { path: 'assets/cg-1.webp', bytes: 1000, width: 1600, height: 900, format: 'webp' as const }];
    expect(lintPack(pack, [...withImage, { path: 'assets/cg-1.mp4', bytes: 1000, format: 'other' }]).map(i => i.path))
      .toEqual(['episodes.0.cg.video', '']);
    expect(lintPack(pack, [...withImage, { path: 'assets/cg-1.mp4', bytes: 1000, format: 'video' }])).toEqual([]);
  });
});

describe('alternate greetings lint', () => {
  test('warns on a repeated opening label and on an image slot that is not in images.yaml', () => {
    const { pack, assets } = good();
    assets.push({ path: 'assets/shop.webp', bytes: 10, format: 'webp' });
    pack.images = [{ label: '책방 안', file: 'assets/shop.webp', when: '책방 안에 들어왔을 때' }];
    const c = pack.characters[0]!;
    c.greetingLabel = '비 오는 날';
    c.greeting = c.greeting + ' {{img::책방 안}}';
    c.alternateGreetings = [
      { label: '비 오는 날', text: '*비가 그친다.* 또 오셨군요. 지난번 그 책은 다 읽으셨습니까? {{img::책방 밖}}' },
      { text: '*등불이 흔들린다.* 오늘은 늦으셨습니다. 찾으시던 책을 꺼내 두었습니다. {{img::책방 안}}' },
    ];
    expect(paths(lintPack(pack, assets))).toEqual([
      'character.yaml:characters.0.alternateGreetings.0.label',
      'character.yaml:characters.0.alternateGreetings.0.text',
    ]);
    c.alternateGreetings[0]!.label = '비 갠 오후';
    c.alternateGreetings[0]!.text = c.alternateGreetings[0]!.text.replace('책방 밖', '책방 안');
    expect(lintPack(pack, assets)).toEqual([]);
  });

  test('does not check image slots when the pack has no image book', () => {
    const { pack, assets } = good();
    pack.characters[0]!.alternateGreetings = [{ text: '*등불이 흔들린다.* 오늘은 늦으셨습니다. 찾으시던 책을 꺼내 두었습니다. {{img::아무거나}}' }];
    expect(lintPack(pack, assets)).toEqual([]);
  });
});
