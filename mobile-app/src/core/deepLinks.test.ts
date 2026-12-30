import { describe, expect, it } from 'vitest';
import { parseMobileDeepLink } from './deepLinks';

describe('parseMobileDeepLink', () => {
  it('parses https universal links for share and profile routes', () => {
    expect(
      parseMobileDeepLink('https://botc-replayer.top/s/AbCd1234_x'),
    ).toEqual({
      kind: 'share',
      slug: 'AbCd1234_x',
    });

    expect(
      parseMobileDeepLink('https://botc-replayer.top/u/StoryTeller_01'),
    ).toEqual({
      kind: 'profile',
      handle: 'storyteller_01',
    });

    expect(
      parseMobileDeepLink('https://botc-replay-player.vercel.app/s/XyZ98765'),
    ).toEqual({
      kind: 'share',
      slug: 'XyZ98765',
    });
  });

  it('parses custom botcfolio:// scheme links', () => {
    expect(parseMobileDeepLink('botcfolio://s/TbMatch-99')).toEqual({
      kind: 'share',
      slug: 'TbMatch-99',
    });

    expect(parseMobileDeepLink('botcfolio://u/ClockMaker')).toEqual({
      kind: 'profile',
      handle: 'clockmaker',
    });
  });

  it('parses web query links (?share= and ?handle=) across bare query and allowed hosts', () => {
    expect(parseMobileDeepLink('?share=ShareSlug01')).toEqual({
      kind: 'share',
      slug: 'ShareSlug01',
    });

    expect(parseMobileDeepLink('?handle=Laolin_99')).toEqual({
      kind: 'profile',
      handle: 'laolin_99',
    });

    expect(
      parseMobileDeepLink('https://botc-replayer.top/?share=ShareSlug02&foo=1'),
    ).toEqual({
      kind: 'share',
      slug: 'ShareSlug02',
    });

    expect(
      parseMobileDeepLink('http://localhost:8081/?handle=QingDeng#section'),
    ).toEqual({
      kind: 'profile',
      handle: 'qingdeng',
    });
  });

  it('handles case-insensitive schemes/hosts/routes and ignores trailing slashes', () => {
    expect(
      parseMobileDeepLink('  HTTPS://BOTC-REPLAYER.TOP/S/KeepCase_77/  '),
    ).toEqual({
      kind: 'share',
      slug: 'KeepCase_77',
    });

    expect(parseMobileDeepLink('BOTCFOLIO://S/MixCase12///')).toEqual({
      kind: 'share',
      slug: 'MixCase12',
    });

    expect(
      parseMobileDeepLink('https://www.botc-replayer.top/U/Mixed_User/'),
    ).toEqual({
      kind: 'profile',
      handle: 'mixed_user',
    });

    expect(parseMobileDeepLink('BOTCFOLIO://U/HeChuan/')).toEqual({
      kind: 'profile',
      handle: 'hechuan',
    });

    expect(parseMobileDeepLink('?SHARE=CaseSlug88')).toEqual({
      kind: 'share',
      slug: 'CaseSlug88',
    });
  });

  it('does not let empty/trailing share shadow explicit handle and keeps first valid duplicate query key', () => {
    expect(parseMobileDeepLink('?share=&handle=Laolin_99')).toEqual({
      kind: 'profile',
      handle: 'laolin_99',
    });

    expect(
      parseMobileDeepLink('https://botc-replayer.top/?handle=Laolin_99&share=ShareSlug01'),
    ).toEqual({
      kind: 'profile',
      handle: 'laolin_99',
    });

    expect(
      parseMobileDeepLink('https://botc-replayer.top/?share=ShareSlug01&handle=Laolin_99'),
    ).toEqual({
      kind: 'share',
      slug: 'ShareSlug01',
    });

    expect(
      parseMobileDeepLink('?share=FirstSlug&share=SecondSlug'),
    ).toEqual({
      kind: 'share',
      slug: 'FirstSlug',
    });

    expect(
      parseMobileDeepLink('?share=&share=SecondSlug&share=ThirdSlug'),
    ).toEqual({
      kind: 'share',
      slug: 'SecondSlug',
    });

    expect(
      parseMobileDeepLink('?handle=FirstUser&handle=SecondUser'),
    ).toEqual({
      kind: 'profile',
      handle: 'firstuser',
    });

    expect(
      parseMobileDeepLink('?handle=&handle=ValidUser&handle=OtherUser'),
    ).toEqual({
      kind: 'profile',
      handle: 'validuser',
    });

    expect(
      parseMobileDeepLink('?share=FirstValid&share=..'),
    ).toBeNull();
  });

  it('strictly rejects path traversal, encoded dots/slashes, nested segments, and illegal characters', () => {
    const invalidInputs = [
      '',
      '   ',
      'not-a-url',
      'javascript:alert(1)',
      'https://evil.example.com/s/ValidSlug12',
      'https://evil.example.com/?share=ValidSlug12',
      'https://botc-replayer.top/s/',
      'https://botc-replayer.top/u/',
      'https://botc-replayer.top/s/..',
      'https://botc-replayer.top/s/../secret',
      'https://botc-replayer.top/s/abc/../def',
      'https://botc-replayer.top/s/%2e%2e',
      'https://botc-replayer.top/s/%2E%2E/abc',
      'https://botc-replayer.top/s/abc%2fdef',
      'https://botc-replayer.top/s/abc%5cdef',
      'https://botc-replayer.top/s/abc/def',
      'https://botc-replayer.top/s//abc123',
      'https://botc-replayer.top/u/bad.handle',
      'https://botc-replayer.top/u/bad@handle',
      'https://botc-replayer.top/u/bad%20handle',
      'botcfolio://s/..',
      'botcfolio://s/%2e%2e',
      'botcfolio://s/abc/def',
      'botcfolio://u/user\\name',
      'botcfolio://unknown/abc123',
      '?share=..',
      '?share=%2e%2e',
      '?share=abc/def',
      '?share=abc%2fdef',
      '?share=bad.slug',
      '?handle=../admin',
      '?handle=bad+name',
      '?handle=bad%2e%2e',
      'https://botc-replayer.top/other/abc123',
    ];

    for (const input of invalidInputs) {
      expect(parseMobileDeepLink(input), `expected null for: ${input}`).toBeNull();
    }
  });
});
