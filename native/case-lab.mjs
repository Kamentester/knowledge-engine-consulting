import { pathToFileURL } from 'node:url';

// Each correction replaces the figures for one period. Keep the first extract intact.
export const cases = [
  {
    question: 'Should we add an invoice approver?',
    unit: 'invoice-days',
    labels: ['Waiting for approval', 'Waiting for missing documents'],
    sources: ['A1: Monday queue report', 'A2: Monday event audit separates paused clocks'],
    rows: [
      [[8, 1], [6, 2], [4, 1]],
      [[2, 7], [3, 5], [1, 4]],
    ],
    actions: ['Check approver cover against hourly arrivals.', 'Pilot a completeness check at intake.'],
    check: 'Compare total elapsed time on the next 30 invoices, including rejected submissions.',
  },
  {
    question: 'Why did cash fall in a profitable month?',
    unit: 'thousand dollars',
    labels: ['Increase in receivables', 'Increase in inventory'],
    sources: ['B1: Draft branch balances', 'B2: Controller corrects the branch account mapping'],
    rows: [
      [[42, 12], [28, 8]],
      [[12, 42], [28, 8]],
    ],
    actions: ['Review overdue balances with collections.', 'Check stock ageing before changing purchase orders.'],
    check: 'Reconcile the next close to bank movements. Check supplier terms and other cash flows.',
    bridge: { profit: 30, cashChange: -60 },
  },
];

export function assess(example, rows) {
  const hold = reason => ({ decision: 'Hold: ' + reason, leader: null });
  if (!Array.isArray(rows) || rows.length !== example.rows[0].length)
    return hold('reconcile the source population.');
  const totals = [0, 0];
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 2) return hold('check both columns.');
    for (const i of [0, 1]) {
      if (!Number.isSafeInteger(row[i]) || row[i] < 0 || !Number.isSafeInteger(totals[i] + row[i]))
        return hold('check missing or out-of-range figures.');
      totals[i] += row[i];
    }
  }
  const sum = totals[0] + totals[1];
  if (!Number.isSafeInteger(sum)) return hold('check the combined amount.');
  if (example.bridge && example.bridge.profit - sum !== example.bridge.cashChange)
    return hold('the cash bridge does not balance.');
  if (totals[0] === totals[1]) return { ...hold('both explanations have equal weight.'), totals };
  const leader = totals[0] > totals[1] ? 0 : 1;
  return { totals, leader, decision: example.actions[leader] };
}

export function report(example) {
  const lines = ['Synthetic case: ' + example.question, example.labels.join(' | ') + ' (' + example.unit + ')'];
  if (example.bridge) lines.push('Assume all other cash effects net to zero. Profit less both increases equals the change in cash.');
  else lines.push('Each row covers one invoice. Each day counts in exactly one queue.');
  for (const [i, rows] of example.rows.entries()) {
    const result = assess(example, rows);
    lines.push(example.sources[i], ...rows.map((row, j) => '  Row ' + (j + 1) + ': ' + row.join(' | ')));
    if (result.totals) {
      lines.push('  Totals: ' + result.totals.join(' | '));
      if (example.bridge) lines.push('  Cash: ' + [example.bridge.profit, ...result.totals].join(' - ') + ' = ' + example.bridge.cashChange);
    }
    lines.push('  First action: ' + result.decision);
  }
  lines.push('Follow-up: ' + example.check);
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(cases.map(report).join('\n\n'));
