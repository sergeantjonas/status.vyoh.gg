import assert from 'node:assert/strict';
import test from 'node:test';
import { read } from '../src/read.ts';
import { answer } from './answers.ts';

/** A good answer with one thing changed, at a path such as `sites.0.since`. */
function changed(path: string, value: unknown): unknown {
  const copy = structuredClone(answer({ 'vyoh.gg': 5 }));
  const steps = path.split('.');
  const last = steps.pop() as string;
  let place = copy as unknown as Record<string, unknown>;
  for (const step of steps) place = place[step] as Record<string, unknown>;
  if (value === undefined) delete place[last];
  else place[last] = value;
  return copy;
}

test('takes a good answer as it is', () => {
  assert.deepEqual(read(answer({ 'vyoh.gg': 5 })), answer({ 'vyoh.gg': 5 }));
});

const FIELDS = {
  now: ['soon 1', 5],
  checkedAt: ['2026-12-28', '2027-01-01T00:00:00Z'],
  groups: [{}, [null], 'none'],
  'groups.0.id': [1, 'media'],
  'groups.0.name': [null],
  sites: [{}, [null], ['vyoh.gg']],
  'sites.0.name': [null, ''],
  'sites.0.address': [5],
  'sites.0.group': [null],
  'sites.0.since': ['soon', null],
  'sites.0.watchedFrom': [0],
  'sites.0.outages': [null, [null]],
  'sites.0.outages.0.from': [null, 'soon'],
  'sites.0.outages.0.until': ['soon', '2020-01-01T00:00:00Z'],
  gaps: [null, [[]]],
  'gaps.0.from': [undefined],
  'gaps.0.until': [false],
};
for (const [field, values] of Object.entries(FIELDS)) {
  test(`refuses an answer without a good ${field}`, () => {
    for (const value of [undefined, ...values]) {
      assert.throws(() => read(changed(field, value)), /another form/, JSON.stringify(value));
    }
  });
}

test('refuses what is no answer at all', () => {
  for (const value of [null, undefined, 'ok', [], {}]) assert.throws(() => read(value));
});

test('a state that it does not know is not known, and so is a fine site in an outage', () => {
  assert.equal(read(changed('sites.1.state', 'resting')).sites[1]?.state, 'unknown');
  assert.equal(read(changed('sites.0.state', 'up')).sites[0]?.state, 'unknown');
});

test('links only to our own sites', () => {
  for (const address of ['x@evil.com', 'vyoh.gg.evil.com', 'evil.com/vyoh.gg', 'vyoh.gg/"onclick'])
    assert.equal(read(changed('sites.0.address', address)).sites[0]?.address, null, address);
});

test('leaves out a field that it does not know', () => {
  assert.equal('reason' in (read(changed('sites.0.reason', 'x')).sites[0] ?? {}), false);
});
