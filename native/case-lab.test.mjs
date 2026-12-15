import test from 'node:test';
import assert from 'node:assert/strict';
import { cases, assess, report } from './case-lab.mjs';

for (const [i, example] of cases.entries()) {
  test(example.question, () => {
    const [first, corrected] = example.rows.map(rows => assess(example, rows));
    assert.deepEqual(first.totals, i ? [70, 20] : [18, 4]);
    assert.deepEqual(corrected.totals, i ? [40, 50] : [6, 16]);
    assert.match(first.decision, i ? /collections/ : /approver cover/);
    assert.match(corrected.decision, i ? /stock ageing/ : /completeness/);
    assert.deepEqual(assess(example, example.rows[0].toReversed()), first);
    for (const source of example.sources) assert.ok(report(example).includes(source));
    for (const bad of [null, [], [[1]], example.rows[0].with(0, [null, 1]),
      example.rows[0].with(0, [1, -1]), example.rows[0].with(0, [1, Number.MAX_SAFE_INTEGER])])
      assert.match(assess(example, bad).decision, /^Hold/);
  });
}
test('hold on ties and unexplained cash movements', () => {
  assert.match(assess(cases[0], [[2, 1], [1, 2], [3, 3]]).decision, /equal/);
  assert.match(assess(cases[1], [[40, 1], [5, 44]]).decision, /equal/);
  assert.match(assess(cases[1], [[42, 12], [28, 7]]).decision, /balance/);
  assert.match(report(cases[1]), /30 - 40 - 50 = -60/);
});
