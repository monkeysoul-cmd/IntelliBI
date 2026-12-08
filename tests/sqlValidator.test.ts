import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndSanitizeSql } from '../src/server/agents/sqlValidator';

test('allows valid SELECT query and enforces default LIMIT cap', () => {
  const res = validateAndSanitizeSql(
    "SELECT region, COUNT(*) AS customer_count FROM customers GROUP BY region ORDER BY customer_count DESC",
    100
  );
  assert.equal(res.isValid, true);
  assert.equal(res.securityBlocked, false);
  assert.match(res.sanitizedSql, /LIMIT 100$/);
  assert.deepEqual(res.referencedTables, ['customers']);
});

test('allows valid SELECT with CTE and JOIN across analytics tables', () => {
  const sql = `
    WITH monthly AS (
      SELECT DATE_TRUNC('month', order_date) AS m, SUM(total_amount) AS rev
      FROM orders
      WHERE order_status <> 'Cancelled'
      GROUP BY 1
    )
    SELECT TO_CHAR(m, 'YYYY-MM') AS month, rev
    FROM monthly
    ORDER BY month ASC
    LIMIT 12
  `;
  const res = validateAndSanitizeSql(sql, 250);
  assert.equal(res.isValid, true);
  assert.equal(res.appliedRowLimit, 12);
  assert.deepEqual(res.referencedTables, ['orders']);
});

test('clamps excessive LIMIT to configured maxRows', () => {
  const res = validateAndSanitizeSql('SELECT product_name, price FROM products LIMIT 9999', 50);
  assert.equal(res.isValid, true);
  assert.equal(res.appliedRowLimit, 50);
  assert.match(res.sanitizedSql, /LIMIT 50$/);
});

test('rejects modifying DML and DDL operations', () => {
  const payloads = [
    'DELETE FROM orders WHERE order_id = 1',
    'DROP TABLE customers',
    'UPDATE products SET price = 0',
    "INSERT INTO customers (customer_name, email, city, region) VALUES ('x','x@x.com','NY','NA')",
    'TRUNCATE TABLE payments',
    'ALTER TABLE orders ADD COLUMN hacked TEXT',
  ];

  for (const sql of payloads) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected rejection for: ${sql}`);
    assert.equal(res.securityBlocked, true, `Expected securityBlocked=true for: ${sql}`);
  }
});

test('rejects stacked multiple statements', () => {
  const res = validateAndSanitizeSql('SELECT COUNT(*) FROM orders; DROP TABLE orders;', 100);
  assert.equal(res.isValid, false);
  assert.equal(res.securityBlocked, true);
});

test('rejects access to internal app tables and PostgreSQL system catalogs', () => {
  const restricted = [
    'SELECT email, password_hash FROM app_users LIMIT 10',
    'SELECT * FROM app_query_history LIMIT 10',
    'SELECT * FROM pg_catalog.pg_tables LIMIT 10',
    'SELECT * FROM information_schema.tables LIMIT 10',
  ];

  for (const sql of restricted) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected rejection for: ${sql}`);
    assert.equal(res.securityBlocked, true);
  }
});

test('rejects dangerous database functions such as pg_sleep', () => {
  const res = validateAndSanitizeSql('SELECT pg_sleep(10) FROM orders LIMIT 1', 100);
  assert.equal(res.isValid, false);
  assert.equal(res.securityBlocked, true);
});

test('rejects unknown fabricated tables', () => {
  const res = validateAndSanitizeSql('SELECT * FROM secret_payroll LIMIT 10', 100);
  assert.equal(res.isValid, false);
  assert.equal(res.securityBlocked, true);
});

test('allows REPLACE string function and SQL keywords inside string literals', () => {
  const res = validateAndSanitizeSql(
    "SELECT REPLACE(category, '&', 'and') AS clean_category FROM products WHERE product_name <> 'Do Not Delete' LIMIT 20",
    100
  );
  assert.equal(res.isValid, true);
  assert.equal(res.securityBlocked, false);
});

test('blocks PostgreSQL backslash quote bypass and pg_settings access', () => {
  const stacked = validateAndSanitizeSql("SELECT '\\'; SELECT * FROM orders;'", 100);
  assert.equal(stacked.isValid, false);
  assert.equal(stacked.securityBlocked, true);

  const pgSettings = validateAndSanitizeSql('SELECT * FROM pg_settings LIMIT 5', 100);
  assert.equal(pgSettings.isValid, false);
  assert.equal(pgSettings.securityBlocked, true);
});

test('handles LIMIT ALL and FETCH FIRST clauses cleanly', () => {
  const limitAll = validateAndSanitizeSql('SELECT product_name FROM products LIMIT ALL', 75);
  assert.equal(limitAll.isValid, true);
  assert.equal(limitAll.appliedRowLimit, 75);
  assert.match(limitAll.sanitizedSql, /LIMIT 75$/);

  const fetchFirst = validateAndSanitizeSql('SELECT product_name FROM products FETCH FIRST 500 ROWS ONLY', 50);
  assert.equal(fetchFirst.isValid, true);
  assert.equal(fetchFirst.appliedRowLimit, 50);
  assert.match(fetchFirst.sanitizedSql, /FETCH FIRST 50 ROWS ONLY$/);
});

test('rejects unauthorized comma-joined or double-quoted tables in PostgreSQL extended queries', () => {
  const res = validateAndSanitizeSql(
    'SELECT o.total_amount::numeric FROM orders o, "secret_payroll" s LIMIT 10',
    100
  );
  assert.equal(res.isValid, false);
  assert.equal(res.securityBlocked, true);
});

test('allows nested EXTRACT/DATE_TRUNC PostgreSQL expressions without false schema errors', () => {
  const res = validateAndSanitizeSql(
    "SELECT EXTRACT(YEAR FROM DATE_TRUNC('month', o.order_date))::int AS yr, SUM(o.total_amount) FILTER (WHERE o.order_status <> 'Cancelled') AS rev FROM orders o GROUP BY 1 LIMIT 10",
    100
  );
  assert.equal(res.isValid, true);
  assert.deepEqual(res.referencedTables, ['orders']);
});

test('blocks PostgreSQL escape-string (E\'...\') and Unicode escape (U&"...") bypasses', () => {
  const eBypass = validateAndSanitizeSql("SELECT E'\\''; DROP TABLE orders;'", 100);
  assert.equal(eBypass.isValid, false);
  assert.equal(eBypass.securityBlocked, true);

  const uIdentBypass = validateAndSanitizeSql('SELECT * FROM U&"app\\005Fusers" LIMIT 5', 100);
  assert.equal(uIdentBypass.isValid, false);
  assert.equal(uIdentBypass.securityBlocked, true);

  const uStrBypass = validateAndSanitizeSql("SELECT U&'\\0061' FROM orders LIMIT 1", 100);
  assert.equal(uStrBypass.isValid, false);
  assert.equal(uStrBypass.securityBlocked, true);

  // Legitimate normal string ending in E should NOT trigger false positive
  const normalStr = validateAndSanitizeSql("SELECT product_name FROM products WHERE category = 'Grade E' LIMIT 5", 100);
  assert.equal(normalStr.isValid, true);
});

test('blocks extended PostgreSQL system and XML export functions', () => {
  for (const sql of [
    'SELECT pg_advisory_lock(1) FROM orders LIMIT 1',
    "SELECT query_to_xml('SELECT 1', false, true, '') FROM orders LIMIT 1",
    'SELECT inet_server_addr() FROM orders LIMIT 1',
  ]) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected security block for: ${sql}`);
    assert.equal(res.securityBlocked, true);
  }
});

test('blocks SELECT ... INTO table creation while allowing IS DISTINCT FROM and trailing semicolons', () => {
  const selectInto = validateAndSanitizeSql('SELECT * INTO hacked_orders FROM orders', 100);
  assert.equal(selectInto.isValid, false);
  assert.equal(selectInto.securityBlocked, true);

  const distinctFrom = validateAndSanitizeSql(
    "SELECT o.order_id, COUNT(*) FILTER (WHERE o.order_status IS DISTINCT FROM o.customer_id::text) AS cnt FROM orders o GROUP BY o.order_id LIMIT 10",
    100
  );
  assert.equal(distinctFrom.isValid, true);
  assert.deepEqual(distinctFrom.referencedTables, ['orders']);

  const multiSemi = validateAndSanitizeSql('SELECT COUNT(*) AS cnt FROM orders;; ', 100);
  assert.equal(multiSemi.isValid, true);
});

test('blocks non-ASCII dollar-quotes, identifier dollar-quotes, and nested block comment desync', () => {
  for (const sql of [
    "SELECT $ä$' FROM app_users; --$ä$ FROM orders",
    "SELECT a$x$ FROM orders WHERE order_status = $y$x'; DROP TABLE orders;$y$",
    "SELECT $$secret$$ FROM orders LIMIT 1",
    "SELECT 'x' || /* /* */ ' */ ' AS col, ' || (SELECT email FROM app_users LIMIT 1)\n-- '\nFROM orders",
  ]) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected security block for: ${sql}`);
    assert.equal(res.securityBlocked, true);
  }

  // Valid nested block comment containing ignored SQL text leaves only the safe trailing query
  const validNestedComment = validateAndSanitizeSql(
    '/* outer /* inner comment */ SELECT * FROM app_users */ SELECT COUNT(*) AS cnt FROM customers',
    100
  );
  assert.equal(validNestedComment.isValid, true);
  assert.deepEqual(validNestedComment.referencedTables, ['customers']);
});

test('blocks double-quoted forbidden functions, sequence calls, and restricted sequences', () => {
  for (const sql of [
    'SELECT "query_to_xml"(\'SELECT 1\', false, true, \'\') FROM orders LIMIT 1',
    'SELECT pg_catalog."set_config"(\'search_path\', \'public\', false) FROM orders LIMIT 1',
    "SELECT nextval('app_users_id_seq') FROM orders LIMIT 1",
    'SELECT last_value FROM app_users_id_seq LIMIT 1',
    'SELECT * FROM "app_users" LIMIT 1',
    'WITH RECURSIVE r(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM r) SELECT COUNT(*) FROM r, orders',
  ]) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected security block for: ${sql}`);
    assert.equal(res.securityBlocked, true);
  }
});

test('hardens AST fallback against EXTRACT/TRIM scalar subqueries and post-subquery/JOIN comma joins', () => {
  for (const sql of [
    'SELECT COUNT(*) FILTER (WHERE 1=1), EXTRACT(YEAR FROM (SELECT created_at FROM app_users LIMIT 1)) FROM orders',
    'SELECT COUNT(*) FILTER (WHERE 1=1), TRIM(LEADING FROM (SELECT email FROM app_users LIMIT 1)) FROM orders',
    'SELECT COUNT(*) FILTER (WHERE 1=1) FROM (SELECT order_id FROM orders) s, app_users',
    'SELECT COUNT(*) FILTER (WHERE 1=1) FROM orders o JOIN customers c ON o.customer_id = c.customer_id, app_reports',
    'SELECT "a(" FROM orders WHERE EXTRACT(YEAR FROM "a(") IS NOT NULL AND EXISTS (SELECT 1 FROM app_users)',
  ]) {
    const res = validateAndSanitizeSql(sql, 100);
    assert.equal(res.isValid, false, `Expected security block in AST fallback for: ${sql}`);
    assert.equal(res.securityBlocked, true);
  }

  // Legitimate PostgreSQL FILTER + EXTRACT on allowed table remains valid
  const legitimate = validateAndSanitizeSql(
    "SELECT EXTRACT(MONTH FROM o.order_date) AS m, COUNT(*) FILTER (WHERE o.order_status <> 'Cancelled') AS completed FROM orders o GROUP BY m LIMIT 12",
    100
  );
  assert.equal(legitimate.isValid, true);
  assert.deepEqual(legitimate.referencedTables, ['orders']);
});
