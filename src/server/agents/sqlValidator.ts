import pkg from 'node-sql-parser';
import { config } from '../core/config.ts';
import type { SqlValidationResult } from './types.ts';

const { Parser } = pkg;
const sqlParser = new Parser();

const FORBIDDEN_KEYWORDS_REGEX =
/\b(INSERT|UPDATE|DELETE|DROP|ALTER|TRUNCATE|CREATE|REPLACE\s+INTO|GRANT|REVOKE|COPY|EXECUTE|EXEC|CALL|DO|VACUUM|ANALYZE|LOCK|MERGE|SET\s+ROLE|SET\s+SESSION|RESET\s+ALL|LISTEN|NOTIFY|PREPARE|DEALLOCATE|DISCARD|REINDEX|CLUSTER|COMMENT\s+ON)\b/i;

const FORBIDDEN_FUNCTION_NAME_PATTERN =
  'pg_[a-z0-9_]*|lo_[a-z0-9_]*|dblink[a-z0-9_]*|query_to_xml[a-z0-9_]*|table_to_xml[a-z0-9_]*|schema_to_xml[a-z0-9_]*|database_to_xml[a-z0-9_]*|cursor_to_xml[a-z0-9_]*|xpath[a-z0-9_]*|xmltable|current_setting|set_config|inet_server_[a-z0-9_]*|inet_client_[a-z0-9_]*|nextval|currval|setval|lastval|txid_current[a-z0-9_]*';

const FORBIDDEN_FUNCTIONS_REGEX = new RegExp(`\\b(${FORBIDDEN_FUNCTION_NAME_PATTERN})\\s*\\(`, 'i');
const FORBIDDEN_FUNCTION_NAME_REGEX = new RegExp(`^(?:[a-z0-9_]+\\.)?(${FORBIDDEN_FUNCTION_NAME_PATTERN})$`, 'i');

const FORBIDDEN_SCHEMAS_OR_TABLES_REGEX =
/\b(pg_[a-z0-9_]*|information_schema|app_(?:users|query_history|reports|settings)[a-z0-9_]*)\b/i;

const ALLOWED_TABLES_SET = new Set<string>(config.allowedAnalyticsTables);

function isPgIdentChar(ch: string): boolean {
  return ch.length > 0 && (/[a-zA-Z0-9_$]/.test(ch) || ch.charCodeAt(0) >= 0x80);
}

const DOLLAR_QUOTE_TAG_REGEX =
  /^\$(?:(?:[a-zA-Z_]|[^\x00-\x7F])(?:[a-zA-Z0-9_]|[^\x00-\x7F])*)?\$/;

function matchDollarQuoteSpan(sql: string, index: number): { tag: string; endIdx: number } | null {
  if (sql[index] !== '$') return null;
  const prev = index > 0 ? sql[index - 1] : '';
  if (isPgIdentChar(prev)) return null;
  const match = sql.slice(index).match(DOLLAR_QUOTE_TAG_REGEX);
  if (!match) return null;
  const tag = match[0];
  const endIdx = sql.indexOf(tag, index + tag.length);
  if (endIdx === -1) return null;
  return { tag, endIdx };
}

function normalizeQuotedIdentifiers(scanTarget: string): string {
  return scanTarget.replace(/"((?:""|[^"])+)"/g, (_, inner: string) => {
    const unquoted = inner.replace(/""/g, '"');
    return ` ${unquoted} `;
  });
}

  /**
   * Strips SQL comments and replaces string literal contents with empty quotes ''
   * so lexical security scans never trigger false positives on user text literals
   * and comments cannot hide dangerous tokens.
   */
  function stripCommentsAndMaskLiterals(sql: string, stripCommentsOnly = false): string {
    let out = '';
    let i = 0;
    while (i < sql.length) {
      const ch = sql[i];
      const next = i + 1 < sql.length ? sql[i + 1] : '';

      // Single-line comment -- ...
      if (ch === '-' && next === '-') {
        while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++;
        out += ' ';
        continue;
      }

      // Nested block comment /* /* ... */ */ (PostgreSQL supports nesting)
      if (ch === '/' && next === '*') {
        i += 2;
        let depth = 1;
        while (i < sql.length && depth > 0) {
          if (sql[i] === '/' && sql[i + 1] === '*') {
            depth++;
            i += 2;
          } else if (sql[i] === '*' && sql[i + 1] === '/') {
            depth--;
            i += 2;
          } else {
            i++;
          }
        }
        out += ' ';
        continue;
      }

      // Single-quoted string literal (PostgreSQL standard strings: '' escapes ')
      if (ch === "'") {
        if (stripCommentsOnly) out += ch;
        else out += "'";
        i++;
        while (i < sql.length) {
          if (sql[i] === "'") {
            if (sql[i + 1] === "'") {
              if (stripCommentsOnly) out += "''";
              i += 2;
              continue;
            }
            if (stripCommentsOnly) out += "'";
            else out += "'";
            i++;
            break;
          }
          if (stripCommentsOnly) out += sql[i];
          i++;
        }
        continue;
      }

      // Double-quoted identifier
      if (ch === '"') {
        out += ch;
        i++;
        while (i < sql.length) {
          out += sql[i];
          if (sql[i] === '"') {
            if (sql[i + 1] === '"') {
              out += '"';
              i += 2;
              continue;
            }
            i++;
            break;
          }
          i++;
        }
        continue;
      }

      // PostgreSQL dollar-quoted string $tag$...$tag$ (ASCII and non-ASCII tags, not attached to identifiers)
      const dollarSpan = matchDollarQuoteSpan(sql, i);
      if (dollarSpan) {
        if (stripCommentsOnly) {
          out += sql.slice(i, dollarSpan.endIdx + dollarSpan.tag.length);
        } else {
          out += "''";
        }
        i = dollarSpan.endIdx + dollarSpan.tag.length;
        continue;
      }

      out += ch;
      i++;
    }
    return out.trim();
  }

  function stripTrailingSemicolon(sql: string): string {
    return sql.replace(/(?:;\s*)+$/, '').trim();
  }

  function hasPostgresEscapeOrUnicodeSyntax(sql: string): boolean {
    for (let i = 0; i < sql.length; i++) {
      const ch = sql[i];
      const prev = i > 0 ? sql[i - 1] : '';
      const isIdentPrev = isPgIdentChar(prev);

      if (!isIdentPrev && (ch === 'E' || ch === 'e') && sql[i + 1] === "'") {
        return true;
      }
      if (
        !isIdentPrev &&
        (ch === 'U' || ch === 'u') &&
        sql[i + 1] === '&' &&
        (sql[i + 2] === "'" || sql[i + 2] === '"')
      ) {
        return true;
      }
      if (!isIdentPrev && ch === '$' && DOLLAR_QUOTE_TAG_REGEX.test(sql.slice(i))) {
        return true;
      }

      if (ch === "'") {
        i++;
        while (i < sql.length) {
          if (sql[i] === "'") {
            if (sql[i + 1] === "'") {
              i += 2;
              continue;
            }
            break;
          }
          i++;
        }
      } else if (ch === '"') {
        i++;
        while (i < sql.length) {
          if (sql[i] === '"') {
            if (sql[i + 1] === '"') {
              i += 2;
              continue;
            }
            break;
          }
          i++;
        }
      }
    }
    return false;
  }

  function hasMultipleStatements(cleanedSql: string): boolean {
    let inSingle = false;
    let inDouble = false;
    for (let i = 0; i < cleanedSql.length; i++) {
      const ch = cleanedSql[i];
        if (ch === "'" && !inDouble) {
          if (inSingle && cleanedSql[i + 1] === "'") {
            i++; // Skip escaped '' in PostgreSQL string literal
            continue;
          }
          inSingle = !inSingle;
        } else if (ch === '"' && !inSingle) {
          if (inDouble && cleanedSql[i + 1] === '"') {
            i++;
            continue;
          }
          inDouble = !inDouble;
        } else if (!inSingle && !inDouble) {
          const dollarSpan = matchDollarQuoteSpan(cleanedSql, i);
          if (dollarSpan) {
            i = dollarSpan.endIdx + dollarSpan.tag.length - 1;
            continue;
          }
          if (ch === ';') {
            return true;
          }
        }
      }
      return false;
    }

    function collectAstMetadata(
      node: unknown,
      cteNames: Set<string>,
      tables: Set<string>,
      schemas: Set<string>,
      statementTypes: Set<string>,
      functions: Set<string>
    ): void {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        for (const item of node) {
          collectAstMetadata(item, cteNames, tables, schemas, statementTypes, functions);
        }
        return;
      }

      const record = node as Record<string, unknown>;

      if (typeof record.type === 'string' && ['select', 'insert', 'update', 'delete', 'drop', 'alter', 'create', 'truncate', 'replace', 'use', 'set'].includes(record.type.toLowerCase())) {
        statementTypes.add(record.type.toLowerCase());
      }
      if (record.into && typeof record.into === 'object') {
        const intoRec = record.into as Record<string, unknown>;
        if (intoRec.expr || intoRec.type === 'into') {
          statementTypes.add('select_into');
        }
      }

      if ((record.type === 'function' || record.type === 'aggr_func') && record.name) {
        const fnNameObj = record.name as Record<string, unknown> | string;
        if (typeof fnNameObj === 'string') {
          functions.add(fnNameObj.toLowerCase());
        } else if (typeof fnNameObj === 'object') {
          const schemaObj = fnNameObj.schema as Record<string, unknown> | undefined;
          if (schemaObj && typeof schemaObj.value === 'string' && schemaObj.value.trim()) {
            schemas.add(schemaObj.value.toLowerCase());
          }
          const nameParts = fnNameObj.name;
          if (Array.isArray(nameParts)) {
            const joined = nameParts
              .map((p) => (p && typeof p === 'object' ? String((p as Record<string, unknown>).value ?? '') : ''))
              .filter(Boolean)
              .join('.');
            if (joined) functions.add(joined.toLowerCase());
          } else if (typeof fnNameObj.value === 'string') {
            functions.add(fnNameObj.value.toLowerCase());
          }
        }
      }

      // Register CTE names so we don't mistake a CTE alias for an unknown physical table
      if (Array.isArray(record.with)) {
        for (const cte of record.with) {
          if (cte && typeof cte === 'object') {
            const cteRec = cte as Record<string, unknown>;
            const nameObj = cteRec.name as Record<string, unknown> | string | undefined;
            if (typeof nameObj === 'string') {
              cteNames.add(nameObj.toLowerCase());
            } else if (nameObj && typeof nameObj.value === 'string') {
              cteNames.add(nameObj.value.toLowerCase());
            }
            collectAstMetadata(cteRec.stmt, cteNames, tables, schemas, statementTypes, functions);
          }
        }
      }

      // Inspect FROM / JOIN clauses
      if (Array.isArray(record.from)) {
        for (const fromItem of record.from) {
          if (fromItem && typeof fromItem === 'object') {
            const itemRec = fromItem as Record<string, unknown>;
            if (typeof itemRec.db === 'string' && itemRec.db.trim()) {
              schemas.add(itemRec.db.toLowerCase());
            }
            if (typeof itemRec.table === 'string' && itemRec.table.trim()) {
              tables.add(itemRec.table.toLowerCase());
            }
            if (itemRec.expr) {
              collectAstMetadata(itemRec.expr, cteNames, tables, schemas, statementTypes, functions);
            }
            if (itemRec.on) {
              collectAstMetadata(itemRec.on, cteNames, tables, schemas, statementTypes, functions);
            }
          }
        }
      }

      // Traverse remaining keys
      for (const [key, val] of Object.entries(record)) {
        if (key === 'with' || key === 'from') continue;
        if (val && typeof val === 'object') {
          collectAstMetadata(val, cteNames, tables, schemas, statementTypes, functions);
        }
      }
    }

    function enforceRowLimit(sql: string, maxRows: number): { sql: string; appliedLimit: number; warning?: string } {
      const safeMax = Number.isFinite(maxRows)
        ? Math.min(Math.max(Math.floor(maxRows), 1), 1000)
        : config.defaultMaxQueryRows;

      // Handle LIMIT ALL / LIMIT NULL
      if (/\bLIMIT\s+(?:ALL|NULL)(\s+OFFSET\s+\d+)?\s*$/i.test(sql)) {
        const clampedSql = sql.replace(
          /\bLIMIT\s+(?:ALL|NULL)(\s+OFFSET\s+\d+)?\s*$/i,
          (_, offsetPart = '') => `LIMIT ${safeMax}${offsetPart}`
        );
        return {
          sql: clampedSql,
          appliedLimit: safeMax,
          warning: `Replaced unbounded LIMIT with maximum allowed ${safeMax} rows.`,
        };
      }

      // Handle FETCH FIRST / NEXT N ROWS ONLY
      const fetchMatch = sql.match(/\bFETCH\s+(?:FIRST|NEXT)\s+(\d+)\s+ROWS?\s+ONLY\s*$/i);
      if (fetchMatch) {
        const requestedFetch = Number(fetchMatch[1]);
        if (requestedFetch > safeMax) {
          const clampedSql = sql.replace(
            /\bFETCH\s+(?:FIRST|NEXT)\s+\d+\s+ROWS?\s+ONLY\s*$/i,
            `FETCH FIRST ${safeMax} ROWS ONLY`
          );
          return {
            sql: clampedSql,
            appliedLimit: safeMax,
            warning: `Clamped requested FETCH ${requestedFetch} to maximum allowed ${safeMax} rows.`,
          };
        }
        return { sql, appliedLimit: requestedFetch };
      }

      // Check top-level trailing LIMIT clause
      const limitMatch = sql.match(/\bLIMIT\s+(\d+)(\s+OFFSET\s+\d+)?\s*$/i);
      if (limitMatch) {
        const requestedLimit = Number(limitMatch[1]);
        if (requestedLimit > safeMax) {
          const clampedSql = sql.replace(
            /\bLIMIT\s+\d+(\s+OFFSET\s+\d+)?\s*$/i,
            (_, offsetPart = '') => `LIMIT ${safeMax}${offsetPart}`
          );
          return {
            sql: clampedSql,
            appliedLimit: safeMax,
            warning: `Clamped requested LIMIT ${requestedLimit} to maximum allowed ${safeMax} rows.`,
          };
        }
        return { sql, appliedLimit: requestedLimit };
      }

      // Append LIMIT safely
      return {
        sql: `${sql}\nLIMIT ${safeMax}`,
        appliedLimit: safeMax,
        warning: `Applied default safety cap of LIMIT ${safeMax}.`,
      };
    }

    /**
     * Node 4: SQL Validation Agent
     * Strictly parses and validates PostgreSQL SQL via AST + security rules.
     * Pure deterministic function — safe to unit test without network or DB.
     */
    export function validateAndSanitizeSql(
      rawSql: string,
      maxRows: number = config.defaultMaxQueryRows
    ): SqlValidationResult {
      const errors: string[] = [];
      const warnings: string[] = [];

      if (!rawSql || !rawSql.trim()) {
        return {
          isValid: false,
          sanitizedSql: '',
          errors: ['Generated SQL query is empty.'],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: false,
        };
      }

      // Strip markdown fences if an LLM accidentally included them
      const unfenced = rawSql
        .replace(/^```(?:sql|postgresql|postgres)?\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

      const noComments = stripCommentsAndMaskLiterals(unfenced, true);
      const cleaned = stripTrailingSemicolon(noComments);
      const scanTarget = stripTrailingSemicolon(stripCommentsAndMaskLiterals(unfenced, false));

      if (!cleaned) {
        return {
          isValid: false,
          sanitizedSql: '',
          errors: ['SQL contains no executable statement after stripping comments.'],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 0. Reject PostgreSQL C-style escape strings (E'...'), Unicode escape literals/identifiers (U&'...'), and dollar-quoted ($...$) strings
      if (hasPostgresEscapeOrUnicodeSyntax(cleaned)) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            'Security violation: PostgreSQL escape-string (E\'...\'), Unicode-escape (U&\'...\'), and dollar-quoted ($...$) literals are prohibited.',
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      const normalizedScanTarget = normalizeQuotedIdentifiers(scanTarget);

      // 1. Reject multiple statements
      if (hasMultipleStatements(cleaned)) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: ['Security violation: Multiple SQL statements are strictly prohibited.'],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 2. Reject modifying / administrative SQL keywords and SELECT ... INTO table creation
      const forbiddenKw = scanTarget.match(FORBIDDEN_KEYWORDS_REGEX);
      if (forbiddenKw) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            `Security violation: Statement contains prohibited operation "${forbiddenKw[0].toUpperCase()}". Only read-only SELECT queries are permitted.`,
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }
      if (/\bINTO\b/i.test(scanTarget)) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            'Security violation: SELECT ... INTO table creation is prohibited in read-only analytics mode.',
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }
      if (/\bWITH\s+RECURSIVE\b/i.test(scanTarget) || /\bWITH\s+RECURSIVE\b/i.test(normalizedScanTarget)) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            'Security violation: Recursive CTEs (WITH RECURSIVE) are prohibited in embedded analytics mode.',
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 3. Reject dangerous PostgreSQL system functions (including double-quoted / schema-qualified forms)
      const forbiddenFn =
        scanTarget.match(FORBIDDEN_FUNCTIONS_REGEX) ??
        normalizedScanTarget.match(FORBIDDEN_FUNCTIONS_REGEX);
      if (forbiddenFn) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            `Security violation: Function "${forbiddenFn[1]}" is prohibited in read-only analytics mode.`,
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 4. Reject unauthorized internal/system schemas, application tables, or their sequences
      const forbiddenSchema =
        scanTarget.match(FORBIDDEN_SCHEMAS_OR_TABLES_REGEX) ??
        normalizedScanTarget.match(FORBIDDEN_SCHEMAS_OR_TABLES_REGEX);
      if (forbiddenSchema) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: [
            `Security violation: Access to restricted schema or internal table "${forbiddenSchema[0]}" is denied.`,
          ],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 5. Must start with SELECT or WITH (CTE)
      if (!/^(SELECT|WITH)\b/i.test(cleaned)) {
        return {
          isValid: false,
          sanitizedSql: cleaned,
          errors: ['Only read-only SELECT queries and SELECT-based CTEs (WITH ...) are allowed.'],
          warnings: [],
          referencedTables: [],
          appliedRowLimit: maxRows,
          securityBlocked: true,
        };
      }

      // 6. AST Parsing with PostgreSQL dialect
      let ast: unknown;
      let astParsed = false;
      const cteNames = new Set<string>();
      const rawTables = new Set<string>();
      const schemas = new Set<string>();
      const statementTypes = new Set<string>();
      const astFunctions = new Set<string>();

      try {
        ast = sqlParser.astify(cleaned, { database: 'PostgresQL' });
        astParsed = true;
        const statements = Array.isArray(ast) ? ast : [ast];
        if (statements.length !== 1) {
          return {
            isValid: false,
            sanitizedSql: cleaned,
            errors: ['Security violation: Multiple statements detected in SQL AST.'],
            warnings: [],
            referencedTables: [],
            appliedRowLimit: maxRows,
            securityBlocked: true,
          };
        }

        const root = statements[0] as Record<string, unknown>;
        if (String(root?.type ?? '').toLowerCase() !== 'select') {
          return {
            isValid: false,
            sanitizedSql: cleaned,
            errors: [
              `Security violation: Root SQL statement type "${String(root?.type ?? 'unknown')}" is not allowed; must be SELECT.`,
            ],
            warnings: [],
            referencedTables: [],
            appliedRowLimit: maxRows,
            securityBlocked: true,
          };
        }

        collectAstMetadata(root, cteNames, rawTables, schemas, statementTypes, astFunctions);
      } catch (parseErr: unknown) {
        // Some valid PostgreSQL syntax (e.g. FILTER (WHERE ...), ::numeric(12,2), DATE_TRUNC with INTERVAL)
        // can occasionally trip node-sql-parser. Check if it's purely a parser dialect quirk vs real syntax error.
        const msg = parseErr instanceof Error ? parseErr.message : String(parseErr);

        // Replace only top-level FROM syntax keywords inside EXTRACT/TRIM/SUBSTRING/OVERLAY calls
        // without erasing scalar subqueries nested inside them.
        const stripFromFunctions = (input: string): string => {
          const fnStartRe = /\b(?:EXTRACT|TRIM|SUBSTRING|OVERLAY)\s*\(/gi;
          const fnSpans: Array<{ start: number; end: number }> = [];
          let m: RegExpExecArray | null;
          while ((m = fnStartRe.exec(input)) !== null) {
            fnSpans.push({ start: m.index, end: fnStartRe.lastIndex - 1 });
          }
          if (fnSpans.length === 0) return input;

          // Replace depth-1 FROM keywords inside matching function calls
          let out = '';
          let i = 0;
          const spanStack: number[] = [];
          let parenDepth = 0;

          while (i < input.length) {
            if (input[i] === '"') {
              out += '"';
              i++;
              while (i < input.length) {
                out += input[i];
                if (input[i] === '"') {
                  if (input[i + 1] === '"') {
                    out += '"';
                    i += 2;
                    continue;
                  }
                  i++;
                  break;
                }
                i++;
              }
              continue;
            }

            if (input[i] === '(') {
              parenDepth++;
              if (fnSpans.some((sp) => sp.end === i)) {
                spanStack.push(parenDepth);
              }
              out += '(';
              i++;
              continue;
            }

            if (input[i] === ')') {
              if (spanStack.length > 0 && spanStack[spanStack.length - 1] === parenDepth) {
                spanStack.pop();
              }
              parenDepth = Math.max(0, parenDepth - 1);
              out += ')';
              i++;
              continue;
            }

            if (
              spanStack.length > 0 &&
              spanStack[spanStack.length - 1] === parenDepth &&
              (input[i] === 'F' || input[i] === 'f') &&
              (i === 0 || !/[a-zA-Z0-9_$]/.test(input[i - 1])) &&
              /^from\b/i.test(input.slice(i))
            ) {
              out += '__pg_from__';
              i += 4;
              continue;
            }

            out += input[i];
            i++;
          }
          return out;
        };

        const fallbackTarget = stripFromFunctions(scanTarget).replace(
          /\bIS\s+(?:NOT\s+)?DISTINCT\s+FROM\b/gi,
          ' = '
        );

        const unquoteIdent = (raw: string) => raw.replace(/^"|"$/g, '').replace(/""/g, '"').toLowerCase();
        const ignoredRelationTokens = new Set([
          'select',
          'lateral',
          'only',
          'unnest',
          'generate_series',
          '__paren__',
          '__pg_from__',
        ]);

        const scanFromSegments = (segment: string): void => {
          let flat = '';
          let i = 0;
          while (i < segment.length) {
            if (segment[i] === '"') {
              flat += '"';
              i++;
              while (i < segment.length) {
                flat += segment[i];
                if (segment[i] === '"') {
                  if (segment[i + 1] === '"') {
                    flat += '"';
                    i += 2;
                    continue;
                  }
                  i++;
                  break;
                }
                i++;
              }
              continue;
            }
            if (segment[i] === '(') {
              const start = i + 1;
              let depth = 1;
              i++;
              while (i < segment.length && depth > 0) {
                if (segment[i] === '"') {
                  i++;
                  while (i < segment.length) {
                    if (segment[i] === '"') {
                      if (segment[i + 1] === '"') {
                        i += 2;
                        continue;
                      }
                      i++;
                      break;
                    }
                    i++;
                  }
                  continue;
                }
                if (segment[i] === '(') depth++;
                else if (segment[i] === ')') depth--;
                i++;
              }
              const inner = depth === 0 ? segment.slice(start, i - 1) : segment.slice(start);
              scanFromSegments(inner);
              flat += ' __paren__ ';
              continue;
            }
            flat += segment[i];
            i++;
          }

          const cteMatches = [
            ...flat.matchAll(
              /\bWITH\s+(?:RECURSIVE\s+)?([a-z_][a-z0-9_$]*|"[^"]+")\s+AS\s+__paren__|,\s*([a-z_][a-z0-9_$]*|"[^"]+")\s+AS\s+__paren__/gi
            ),
          ];
          for (const m of cteMatches) {
            const name = unquoteIdent(m[1] || m[2] || '');
            if (name) cteNames.add(name);
          }

          const fromClauses = [
            ...flat.matchAll(
              /\bFROM\b([\s\S]*?)(?=\b(?:WHERE|GROUP|HAVING|WINDOW|ORDER|LIMIT|FETCH|OFFSET|FOR|UNION|INTERSECT|EXCEPT)\b|$)/gi
            ),
          ];
          for (const fc of fromClauses) {
            for (const part of fc[1].split(',')) {
              const leading = part
                .trim()
                .replace(/^(?:ONLY|LATERAL)\s+/i, '')
                .match(/^(?:([a-z_][a-z0-9_$]*|"[^"]+")\.)?([a-z_][a-z0-9_$]*|"[^"]+")/i);
              if (leading) {
                if (leading[1]) schemas.add(unquoteIdent(leading[1]));
                if (leading[2]) {
                  const tbl = unquoteIdent(leading[2]);
                  if (!ignoredRelationTokens.has(tbl)) rawTables.add(tbl);
                }
              }

              const joinMatches = [
                ...part.matchAll(
                  /\bJOIN\s+(?:ONLY\s+)?(?:LATERAL\s+)?(?:([a-z_][a-z0-9_$]*|"[^"]+")\.)?([a-z_][a-z0-9_$]*|"[^"]+")/gi
                ),
              ];
              for (const jm of joinMatches) {
                if (jm[1]) schemas.add(unquoteIdent(jm[1]));
                if (jm[2]) {
                  const tbl = unquoteIdent(jm[2]);
                  if (!ignoredRelationTokens.has(tbl)) rawTables.add(tbl);
                }
              }
            }
          }
        };

        scanFromSegments(fallbackTarget);

        // If the query has unbalanced parentheses (outside identifiers/literals) or obvious broken syntax, flag invalid
        let parenBalance = 0;
        let unbalanced = false;
        for (let i = 0; i < scanTarget.length; i++) {
          if (scanTarget[i] === '"') {
            i++;
            while (i < scanTarget.length) {
              if (scanTarget[i] === '"') {
                if (scanTarget[i + 1] === '"') {
                  i += 2;
                  continue;
                }
                break;
              }
              i++;
            }
            continue;
          }
          if (scanTarget[i] === '(') parenBalance++;
          else if (scanTarget[i] === ')') {
            parenBalance--;
            if (parenBalance < 0) {
              unbalanced = true;
              break;
            }
          }
        }
        if (unbalanced || parenBalance !== 0 || rawTables.size === 0) {
          errors.push(`SQL syntax validation error: ${msg}`);
        } else {
          warnings.push('Validated PostgreSQL-extended syntax with strict read-only lexical & table guards.');
        }
      }

      // 7. Verify all AST statement types are strictly SELECT and functions are safe
      if (astParsed) {
        for (const st of statementTypes) {
          if (st !== 'select') {
            errors.push(`Security violation: Nested "${st.toUpperCase()}" statement is not permitted.`);
          }
        }
        for (const fn of astFunctions) {
          if (FORBIDDEN_FUNCTION_NAME_REGEX.test(fn)) {
            errors.push(
              `Security violation: Function "${fn}" is prohibited in read-only analytics mode.`
            );
          }
        }
      }

      // 8. Verify schemas (only 'public' allowed if specified)
      for (const sch of schemas) {
        if (sch !== 'public') {
          errors.push(`Security violation: Unauthorized schema "${sch}". Only public analytics tables are permitted.`);
        }
      }

      // 9. Verify every physical table is in the analytics allowlist
      const referencedTables: string[] = [];
      for (const tbl of rawTables) {
        if (cteNames.has(tbl)) continue;
        referencedTables.push(tbl);
        if (!ALLOWED_TABLES_SET.has(tbl)) {
          errors.push(
            `Unauthorized or unknown table "${tbl}". Allowed tables: ${config.allowedAnalyticsTables.join(', ')}.`
          );
        }
      }

      // 10. Reject expensive unbounded CROSS JOINs
        if (/\bCROSS\s+JOIN\b/i.test(scanTarget)) {
          errors.push('Potentially expensive CROSS JOIN detected. Use explicit join conditions instead.');
        }

        if (errors.length > 0) {
          const isSecurity = errors.some((e) => e.startsWith('Security violation') || e.startsWith('Unauthorized'));
          return {
            isValid: false,
            sanitizedSql: cleaned,
            errors,
            warnings,
            referencedTables,
            appliedRowLimit: maxRows,
            securityBlocked: isSecurity,
          };
        }

        // 11. Enforce row limit cap
        const limited = enforceRowLimit(cleaned, maxRows);
        if (limited.warning) {
          warnings.push(limited.warning);
        }

        return {
          isValid: true,
          sanitizedSql: limited.sql,
          errors: [],
          warnings,
          referencedTables,
          appliedRowLimit: limited.appliedLimit,
          securityBlocked: false,
        };
      }
