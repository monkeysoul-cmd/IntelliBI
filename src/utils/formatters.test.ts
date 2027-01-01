import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCsvString,
  formatCellValue,
  formatColumnHeader,
  formatCurrency,
  formatPercent,
} from './formatters';

test('formats currency, percentages, and column headers accurately', () => {
  assert.equal(formatCurrency(125000), '$125,000');
  assert.equal(formatCurrency(84.5), '$84.50');
  assert.equal(formatCurrency(1_250_000, true), '$1.25M');
  assert.equal(formatCurrency(1_250_000_000, true), '$1.25B');
  assert.equal(formatCurrency(1_750_000_000_000, true), '$1.75T');
  assert.equal(formatPercent(14.26), '+14.3%');
  assert.equal(formatPercent(-3.4), '-3.4%');
  assert.equal(formatColumnHeader('avg_order_value'), 'Avg Order Value');
  assert.equal(formatCellValue('total_revenue', 4500), '$4,500');
  assert.equal(formatCellValue('margin_pct', 48.2), '48.2%');
});

test('builds RFC-4180 compliant CSV escaping commas and quotes', () => {
  const csv = buildCsvString(
    ['product_name', 'revenue'],
    [
      { product_name: 'UltraView 38" 5K, Curved', revenue: 12990 },
      { product_name: 'ProDock Hub', revenue: 3490 },
    ]
  );
  assert.equal(
    csv,
    'product_name,revenue\n"UltraView 38"" 5K, Curved",12990\nProDock Hub,3490'
  );
});

test('neutralizes CSV formula injection while preserving negative numbers', () => {
  const csv = buildCsvString(
    ['label', 'delta'],
    [
      { label: "=CMD|'/C calc'!A0", delta: -42.5 },
      { label: '+SUM(1,2)', delta: 100 },
      { label: '@SUM(A1:A2)', delta: 0 },
    ]
  );
  assert.equal(
    csv,
    "label,delta\n'=CMD|'/C calc'!A0,-42.5\n\"'+SUM(1,2)\",100\n'@SUM(A1:A2),0"
  );
});
