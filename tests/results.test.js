import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hasNextRound, isSuccessful, placeLabel } from '../public/match.js';
import { resultOrder, revealDelay, revealedCount, addRoundScores, roundPoints } from '../public/results.js';

test('미완주부터 꼴찌→1위 순서로 공개하고 30명도 8초 안에 공개한다', () => {
  const rows = [{ id: 'second', status: 'finished', rank: 2 }, { id: 'dnf', status: 'dnf', rank: null }, { id: 'first', status: 'finished', rank: 1 }];
  assert.deepEqual(resultOrder(rows).map((r) => r.id), ['dnf', 'second', 'first']);
  assert.equal(rows[0].id, 'second', '서버 원본을 변경하지 않는다');
  assert.equal(revealedCount(30, 0), 0);
  for (let i = 0; i < 30; i++) {
    assert.equal(revealedCount(30, revealDelay(i, 30)), i + 1);
    assert.equal(revealedCount(30, revealDelay(i, 30) - 1), i);
  }
  assert.ok(revealDelay(29, 30) < 8000);
});

test('탈락전과 부활전에서만 공개한 카드와 소개 카드에 최종 통과 여부를 붙인다', () => {
  const source = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const reveal = source.match(/^function updateResultReveal\(\) \{[\s\S]*?^\}/m)[0];
  // 실제 공개 함수를 실행합니다. 완주했어도 정원 밖이면 탈락, 동시에 떨어져도 공동 통과할 수 있습니다.
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: String(i), name: '젤리', rank: 30 - i,
    status: i === 1 ? 'eliminated' : 'finished', qualified: i === 1 }));
  const makeReveal = Function('room', 'orderedResults', '$', 'hasNextRound', 'isSuccessful', 'placeLabel', `
    const myId = '0', skipReveal = false, revealStart = 0, escapeHTML = s => s, nextStage = () => '결승';
    const matchMedia = () => ({ matches: false }), revealedCount = () => count;
    let shownResults = 0, count = 0;
    ${reveal}
    return n => { count = n; updateResultReveal(); };
  `);
  for (const [matchMode, isRevival, matchOver, colored] of [
    ['elimination', false, false, true], ['elimination', true, false, true],
    ['elimination', true, true, false], ['elimination', false, true, false], ['single', false, false, false], ['series', false, false, false],
  ]) {
    const element = () => ({ dataset: {}, style: {}, classList: { add() {}, toggle() {} }, setAttribute() {}, querySelector: element });
    const nodes = {}, $ = key => nodes[key] ??= element();
    const tiles = $('#results-list').children = rows.map(element);
    const room = { phase: 'results', settings: { matchMode }, isRevival, matchOver };
    const show = makeReveal(room, rows, $, hasNextRound, isSuccessful, placeLabel);
    for (const n of [0, 1, 2]) {
      show(n);
      for (const [i, tile] of tiles.entries()) assert.equal(tile.dataset.qualified, colored && i < n ? rows[i].qualified : undefined);
      assert.equal($('#result-spotlight').dataset.qualified, colored && n ? rows[n - 1].qualified : undefined);
    }
  }
});

test('공개된 통과·탈락 카드의 글자 대비는 각각 4.5 대 1 이상이다', () => {
  const css = readFileSync(new URL('../public/camp-ui.css', import.meta.url), 'utf8');
  const luminance = hex => hex.match(/../g).reduce((sum, pair, i) => {
    const c = parseInt(pair, 16) / 255;
    return sum + [.2126, .7152, .0722][i] * (c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  }, 0);
  const colors = [...css.matchAll(/--result-paper:#(\w{6})[^}]+--result-ink:#(\w{6})/g)];
  assert.equal(colors.length, 2);
  assert.notEqual(colors[0][1], colors[1][1]);
  for (const [, paper, ink] of colors) assert.ok((luminance(paper) + .05) / (luminance(ink) + .05) >= 4.5);
});

test('순위 점수 합산, 미완주0점, 역전·공동 순위·원본 보존', () => {
  const round = (ids) => ids.map((id, i) => ({ id, name: id, character: 'bean', color: 'blue', status: i === 2 ? 'dnf' : 'finished', rank: i === 2 ? null : i + 1 }));
  const first = addRoundScores([], round(['a', 'b', 'c']));
  assert.deepEqual(first.map((r) => [r.id, r.score]), [['a', 4], ['b', 2], ['c', 0]]);
  const second = addRoundScores(first, round(['b', 'c', 'a']));
  assert.deepEqual(second.map((r) => [r.id, r.score, r.rank]), [['b', 6, 1], ['a', 4, 2], ['c', 2, 3]]);
  assert.equal(first[0].score, 4);
  const tied = addRoundScores(first, round(['b', 'a', 'c']));
  assert.deepEqual(tied.map((r) => r.rank), [1, 1, 3]);
});

test('참가 인원 비례 보너스: 반올림, 4위 이하 기본점수, 미완주 포함, 매판 동일 배점', () => {
  for (const [count, expected] of [[10, [13, 11, 9, 7]], [20, [26, 22, 20, 17]], [26, [34, 29, 27, 23]], [30, [39, 34, 31, 27]]]) {
    assert.deepEqual([1, 2, 3, 4].map(rank => roundPoints({ status: 'finished', rank }, count)), expected);
    assert.equal(roundPoints({ status: 'finished', rank: count }, count), 1);
    assert.equal(roundPoints({ status: 'dnf', rank: null }, count), 0);
  }
  for (let count = 1; count <= 30; count++) {
    const points = Array.from({ length: count }, (_, i) => roundPoints({ status: 'finished', rank: i + 1 }, count));
    assert.ok(points.every((score, i) => Number.isInteger(score) && score > 0 && (!i || score < points[i - 1])));
  }
  const results = Array.from({ length: 26 }, (_, i) => ({ id: String(i), status: i ? 'dnf' : 'finished', rank: i ? null : 1 }));
  let scores = [];
  for (let round = 1; round <= 7; round++) {
    scores = addRoundScores(scores, results);
    assert.equal(scores[0].score, 34 * round, '3·5·7번째 판에도 추가 배율이 없다');
    assert.ok(scores.slice(1).every(row => row.score === 0));
  }
});
