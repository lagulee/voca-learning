import test from 'node:test';
import assert from 'node:assert/strict';
import { newState, review, dueCards, startOfDay, addDays, SCHED } from '../src/scheduler.js';

const T0 = new Date(2026, 10, 11, 20, 30).getTime();
const days = (s, now = T0) => Math.round((s.due - startOfDay(now)) / 86400000);

test('연속 성공: 1 → 3 → 7 → 16일, 그 뒤는 EF 곱', () => {
  let s = newState('a', T0);
  const seq = [];
  for (let i = 0; i < 6; i++) { s = review(s, 2, T0); seq.push(s.interval); }
  assert.deepEqual(seq.slice(0, 4), [1, 3, 7, 16]);
  assert.ok(seq[4] > 16 && seq[5] > seq[4]);
  assert.ok(s.ef <= SCHED.EF_MAX);
});

test('몰랐다: 내일 다시, 연속 횟수 0, 취약 표시, EF 하락(하한 유지)', () => {
  let s = review(review(newState('a', T0), 2, T0), 2, T0); // interval 3
  s = review(s, 0, T0);
  assert.equal(s.interval, 1); assert.equal(s.reps, 0); assert.equal(s.lapses, 1); assert.equal(s.weak, true);
  assert.equal(days(s), 1);
  for (let i = 0; i < 20; i++) s = review(s, 0, T0);
  assert.equal(s.ef, SCHED.EF_MIN);
});

test('헷갈렸다: 간격 ×1.2(최소 1일), 연속 횟수는 그대로', () => {
  let s = { ...newState('a', T0), interval: 10, reps: 3 };
  s = review(s, 1, T0);
  assert.equal(s.interval, 12); assert.equal(s.reps, 3);
  assert.equal(review(newState('b', T0), 1, T0).interval, 1);
});

test('취약 카드는 두 번 연속 성공하면 해제', () => {
  let s = review(newState('a', T0), 0, T0);
  s = review(s, 2, T0); assert.equal(s.weak, true);
  s = review(s, 2, T0); assert.equal(s.weak, false);
});

test('간격은 줄어들지 않는다(헷갈림 뒤 성공)', () => {
  let s = { ...newState('a', T0), interval: 8, reps: 2 };
  s = review(s, 2, T0);
  assert.ok(s.interval >= 8);
});

test('시험 모드: 예정일을 시험 전날로 당긴다', () => {
  const exam = addDays(startOfDay(T0), 5);
  let s = { ...newState('a', T0), interval: 16, reps: 4 };
  s = review(s, 2, T0, { examDay: exam });
  assert.equal(s.due, addDays(exam, -1));
  const late = review(newState('b', T0), 2, T0, { examDay: startOfDay(T0) });
  assert.equal(late.due, startOfDay(T0)); // 시험이 오늘이면 오늘 안에 다시
});

test('dueCards: 오늘 도래분만, 취약 우선, 상한', () => {
  const mk = (id, interval, weak = false) => ({ ...review(newState(id, T0), 2, T0), id, due: addDays(startOfDay(T0), interval), weak });
  const states = [mk('a', 0), mk('b', 1), mk('c', -2, true), mk('d', 0)];
  assert.deepEqual(dueCards(states, T0).map((s) => s.id), ['c', 'a', 'd']);
  assert.equal(dueCards(states, T0, 2).length, 2);
  // 한 번도 복습하지 않은(새) 상태는 복습 대상이 아니다
  assert.equal(dueCards([newState('n', T0)], T0).length, 0);
});

test('dueCards: 틀린 카드 중심, 안 틀린 카드는 소량만, 하루 상한', () => {
  const mk = (id, weak, lapses = 0) => ({ ...review(newState(id, T0), 2, T0), id, due: startOfDay(T0), weak, lapses });
  const states = [...Array.from({ length: 20 }, (_, i) => mk('ok' + i, false)), mk('w1', true, 1), mk('w2', false, 2)];
  const ids = dueCards(states, T0).map((s) => s.id);
  assert.equal(ids.length, SCHED.OK_QUOTA + 2);
  assert.deepEqual(ids.slice(0, 2).sort(), ['w1', 'w2']);
  const bad = Array.from({ length: 30 }, (_, i) => mk('b' + i, true, 1));
  assert.equal(dueCards(bad, T0).length, SCHED.REVIEW_CAP);
});
