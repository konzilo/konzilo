// Where a redirect leads in the dev server: which pattern of several answers, and what becomes of the visitor's query. The
// web server does the same (tests/web-server.test.js, acceptance/web-server.test.js).
import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { patternMatcher } from '../src/format/patterns.js';
import { isSource, location } from '../src/format/redirects.js';

const answers = (rules) => {
  const { answer } = patternMatcher(rules.map(([pattern, to]) => ({ pattern, to, status: 301 })), { isPath: isSource });
  return (path, query = null) => answer(path, query)?.location;
};

describe('a pattern', () => {
  test('is held against the path as the browser sent it, and else with its percent signs read, before the next one is', () => {
    const answer = answers([['^/room\\s(\\d+)$', '/rooms/$1'], ['^/g%C3%A4st/(.*)$', '/guests/$1'], ['^/(.*)$', '/all/$1']]);
    assert.equal(answer('/room%2012'), '/rooms/12');
    assert.equal(answer('/g%C3%A4st/anna%20b'), '/guests/anna%20b');
    assert.equal(answer('/room%20twelve'), '/all/room%20twelve');
    assert.equal(answer('/room%E412'), '/all/room%E412', 'an address whose percent signs say no text');
  });

  test('hands on what its groups matched as the browser sent it, where it matches the path so', () => {
    assert.equal(answers([['^/old/(.*)$', '/new/$1']])('/old/a%2Fb%20c'), '/new/a%2Fb%20c');
  });

  test('leads to no other host by a path whose percent signs are read', () => {
    const answer = answers([['^/room\\s(.*)$', '/$1']]);
    for (const path of ['/room%20%2Fother.example', '/room%20%5Cother.example', '/room%20%09%2Fother.example']) assert.equal(answer(path), undefined, path);
    assert.equal(answer('/room%2012'), '/12');
  });
});

describe('the visitor\'s query', () => {
  test('goes before the place on the page a target names', () => {
    assert.equal(answers([['^/old/(.*)$', '/new/$1#prices']])('/old/a', 'from=b'), '/new/a?from=b#prices');
    assert.equal(answers([['^/old/(.*)$', '/new/#$1']])('/old/prices', 'from=b'), '/new/?from=b#prices');
    assert.equal(location({ from: '/old/', to: '/new/#prices' }, 'from=b'), '/new/?from=b#prices');
    assert.equal(location({ from: '/old/', to: 'https://other.example/#prices' }, 'from=b'), 'https://other.example/?from=b#prices');
  });

  test('is left out where the target has one of its own, which a ? in the place is not', () => {
    assert.equal(answers([['^/old/(.*)$', '/new/?a=$1#prices']])('/old/a', 'from=b'), '/new/?a=a#prices');
    assert.equal(answers([['^/old/(.*)$', '/new/$1#why?']])('/old/a', 'from=b'), '/new/a?from=b#why?');
    assert.equal(location({ from: '/old/', to: '/new/?a=1#prices' }, 'from=b'), '/new/?a=1#prices');
    assert.equal(location({ from: '/old/', to: '/new/#why?' }, 'from=b'), '/new/?from=b#why?');
  });

  test('leaves the target as it is where there is none', () => {
    assert.equal(answers([['^/old/(.*)$', '/new/$1#prices']])('/old/a'), '/new/a#prices');
    assert.equal(answers([['^/old/(.*)$', '/new/$1#prices']])('/old/a', ''), '/new/a#prices');
    assert.equal(location({ from: '/old/', to: '/new/#prices' }, null), '/new/#prices');
  });
});
