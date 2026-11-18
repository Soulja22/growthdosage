import test from 'node:test';
import assert from 'node:assert/strict';
import { BOOKS, CHAPTERS, PLAN, summarize, readingLabel } from '../lib/plan.ts';

test('canonical dataset contains 66 books and all 1,189 chapters exactly once', () => {
  assert.equal(BOOKS.length, 66);
  assert.equal(CHAPTERS.length, 1189);
  assert.equal(new Set(CHAPTERS.map(c => c.key)).size, 1189);
  assert.equal(CHAPTERS.filter(c => c.testament === 'OT').length, 929);
  assert.equal(CHAPTERS.filter(c => c.testament === 'NT').length, 260);
});
test('360 days each have four OT and one NT assignments, covering the whole Bible', () => {
  assert.equal(PLAN.length, 360);
  for (const [index, day] of PLAN.entries()) {
    assert.equal(day.day, index + 1);
    assert.equal(day.chapters.length, 5);
    assert.equal(day.chapters.filter(c => c.testament === 'OT').length, 4);
    assert.equal(day.chapters.filter(c => c.testament === 'NT').length, 1);
  }
  const all = PLAN.flatMap(d => d.chapters);
  assert.equal(new Set(all.map(c => c.id)).size, 1800);
  assert.equal(new Set(all.map(c => c.key)).size, 1189);
  assert.equal(all.filter(c => c.pass === 2).length, 611);
  assert.deepEqual(all.filter(c => c.pass === 1 && c.testament === 'OT').map(c=>c.key),CHAPTERS.filter(c=>c.testament==='OT').map(c=>c.key));
  assert.deepEqual(all.filter(c => c.pass === 1 && c.testament === 'NT').map(c=>c.key),CHAPTERS.filter(c=>c.testament==='NT').map(c=>c.key));
});
test('wrap boundaries keep canonical order with separate repeat IDs', () => {
  assert.equal(PLAN[232].chapters[0].key, 'Malachi:4');
  assert.equal(PLAN[232].chapters[1].key, 'Genesis:1');
  assert.equal(PLAN[232].chapters[1].pass, 2);
  assert.equal(PLAN[259].chapters[4].key, 'Revelation:22');
  assert.equal(PLAN[260].chapters[4].key, 'Matthew:1');
  assert.equal(PLAN[260].chapters[4].pass, 2);
  assert.equal(readingLabel(PLAN[232].chapters.slice(0,4)), 'Malachi 4, Genesis 1–3');
});
test('partial, out-of-order, undone and finished days preserve continuity', () => {
  const p = {};
  const check = id => p[id] = {checked:true, revision:1};
  assert.equal(summarize(p).currentDay, 1);
  [0,1,2,3,5,6,7,8,9].forEach(check);
  assert.equal(summarize(p).completedDays, 1);
  assert.equal(summarize(p).currentDay, 1);
  check(4);
  assert.equal(summarize(p).currentDay, 3);
  p[0].checked = false;
  assert.equal(summarize(p).currentDay, 1);
  for (let i=0;i<1800;i++) check(i);
  assert.deepEqual(summarize(p), {completed:1800,remaining:0,completedDays:360,currentDay:null,percent:100,unique:1189});
});
test('repeat checkboxes do not complete other occurrences', () => {
  const repeated = PLAN[232].chapters[1];
  const p = { [repeated.id]: { checked:true, revision:1 } };
  assert.equal(p[0], undefined);
  assert.equal(summarize(p).completed, 1);
  assert.equal(summarize(p).unique, 1);
  assert.equal(summarize(p).completedDays, 0);
});
