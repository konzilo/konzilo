// The three polyfills Konzilo's frame and following menu load where a browser lacks a feature: each small, doing nothing
// where the browser has the feature, and touching nothing of a page but a flag of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('each polyfill names its feature and its end, and sets a flag or an attribute and nothing else', () => {
  // The scroll timelines' stands in also where the browser's style queries miss what they set, as Firefox's do. The scroll
  // markers' marks the link of the section being read in a following menu.
  for (const [file, guard] of [['frame/scroll-timeline-polyfill.js', "const timelines = CSS.supports('animation-timeline: scroll()');\nif (!timelines || !follows()) {"], ['frame/scroll-state-polyfill.js', "if (!CSS.supports('container-type: scroll-state')) {"], ['render/scroll-markers-polyfill.js', "if (!CSS.supports('scroll-target-group: auto')) {"]]) {
    const source = readFileSync(new URL(`../src/design/${file}`, import.meta.url), 'utf8');
    assert.match(source, /^\/\/ Polyfill for /, `${file} says what it stands in for`);
    assert.match(source, /Delete this file once every engine has/, `${file} says when it goes`);
    assert.ok(source.includes(guard), `${file} does nothing where the browser has the feature`);
    assert.ok(source.split('\n').length <= 45, `${file} is small`);
    // Its test of the browser tries two elements of its own, in a shadow tree, and removes them at once.
    const follows = source.match(/^const follows = .*$/m)?.[0] ?? '';
    if (follows) assert.match(follows, /attachShadow\(.*document\.documentElement\.append\(host\);.*host\.remove\(\);/);
    // Else it sets a flag or an attribute and nothing else: no style but custom properties, no markup, no class.
    const rest = source.replace(follows, '');
    assert.doesNotMatch(rest, /\.style\.(?!setProperty\(|getPropertyValue\()|classList|innerHTML|createElement/, file);
    assert.doesNotMatch(rest, /setProperty\((?!flag)/, file);
  }
});
