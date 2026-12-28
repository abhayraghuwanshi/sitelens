// SQL builders for the GA4 BigQuery export. Pure functions: (site.bq, range,
// options) → { sql, params }. User-supplied values always travel as named
// parameters; identifiers and dates are validated before they are inlined.
//
// Every analysis is written against one `sessions` shape:
//   user_id, session_id, session_date, first_touch_date, started_at, ended_at,
//   device, os, browser, country, source, medium, pages ARRAY<STRING>,
//   seq ARRAY<STRUCT<k STRING, ts INT64>>   -- 'page:/pricing' | 'event:sign_up'
// It comes from raw events, or from the table `rollupSql` materializes.

const IDENT = /^[A-Za-z0-9_.:$-]+$/;
const YMD = /^\d{8}$/;

function ident(...parts) {
  for (const part of parts) {
    if (!part || !IDENT.test(part)) throw new Error(`Invalid BigQuery identifier: ${part}`);
  }
  return `\`${parts.join('.')}\``;
}

function ymdToIso(ymd) {
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`;
}

function ymd(date) {
  return `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
}

export const WAREHOUSE_RANGES = [
  { key: '7d', label: '7d', days: 7 },
  { key: '28d', label: '28d', days: 28 },
  { key: '90d', label: '90d', days: 90 },
];

// The daily export lands the next day, so ranges end yesterday — or at a fixed
// endDate for static datasets such as Google's public GA4 sample.
export function warehouseRange(rangeKey = '28d', { endDate = '', now = new Date() } = {}) {
  // `yesterday` (Story's daily check) is one day: the export already ends yesterday.
  const exactDay = /^\d{4}-\d{2}-\d{2}$/.test(rangeKey) && !Number.isNaN(Date.parse(`${rangeKey}T00:00:00Z`));
  const option = exactDay ? { key: rangeKey, days: 1 } : rangeKey === 'yesterday' ? { key: 'yesterday', days: 1 } : WAREHOUSE_RANGES.find((r) => r.key === rangeKey) || WAREHOUSE_RANGES[1];
  const end = exactDay ? new Date(`${rangeKey}T12:00:00`) : endDate ? new Date(`${endDate}T12:00:00`) : new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  const start = new Date(end);
  start.setDate(start.getDate() - (option.days - 1));
  const range = { key: option.key, days: option.days, start: ymd(start), end: ymd(end) };
  return { ...range, startDate: ymdToIso(range.start), endDate: ymdToIso(range.end), fixedEnd: Boolean(endDate) };
}

export function eventsTable(bq) {
  return `${ident(bq.dataProject || bq.billingProject, bq.dataset).slice(0, -1)}.events_*\``;
}

const SUFFIX = /^(intraday_)?\d{8}$/;

// For each day in the range, pick the daily table when it exists, else the
// streaming export's intraday table — never both, so no day is double counted.
// tableIds: table names in the dataset (events_20261022, events_intraday_20261023…).
export function planSuffixes(tableIds, range) {
  const daily = new Set();
  const intraday = new Set();
  for (const id of tableIds) {
    const m = /^events_(intraday_)?(\d{8})$/.exec(id);
    if (!m || m[2] < range.start || m[2] > range.end) continue;
    (m[1] ? intraday : daily).add(m[2]);
  }
  const days = [...new Set([...daily, ...intraday])].sort();
  const suffixes = days.map((d) => (daily.has(d) ? d : `intraday_${d}`));
  return {
    suffixes,
    dailyDays: days.filter((d) => daily.has(d)).length,
    intradayDays: days.filter((d) => !daily.has(d)).length,
    firstDay: days[0] || '',
    lastDay: days.at(-1) || '',
  };
}

export function eventFilter(bq, range, { stream = true } = {}) {
  if (!YMD.test(range.start) || !YMD.test(range.end)) throw new Error('Invalid range');
  // Date-sharded tables prune on _TABLE_SUFFIX only when it is compared to constants.
  let clause = `_TABLE_SUFFIX BETWEEN '${range.start}' AND '${range.end}'`;
  if (Array.isArray(range.suffixes)) {
    if (!range.suffixes.every((x) => SUFFIX.test(x))) throw new Error('Invalid table suffix');
    clause = range.suffixes.length ? `_TABLE_SUFFIX IN (${range.suffixes.map((x) => `'${x}'`).join(', ')})` : 'FALSE';
  }
  const clauses = [clause];
  if (stream && bq.streamId) clauses.push(`stream_id = @stream_id`);
  return clauses.join('\n    AND ');
}

function baseParams(bq) {
  return bq.streamId ? { stream_id: String(bq.streamId) } : {};
}

const PATH_OF = (expr) => `IFNULL(REGEXP_EXTRACT(${expr}, r'^https?://[^/?#]+(/[^?#]*)'), '/')`;
const PARAM = (key, kind = 'string_value') => `(SELECT value.${kind} FROM UNNEST(event_params) WHERE key = '${key}')`;

export function sessionsFromEvents(bq, range) {
  return `SELECT
    user_id, session_id, session_date, first_touch_date, started_at, ended_at,
    device, os, browser, country, source, medium, visit_source, visit_medium, engaged,
    -- Collapse reloads: drop a page view that repeats the previous one.
    ARRAY(
      SELECT p FROM UNNEST(raw_pages) AS p WITH OFFSET o
      WHERE o = 0 OR p != raw_pages[SAFE_OFFSET(o - 1)]
      ORDER BY o
    ) AS pages,
    seq
  FROM (
    SELECT
      user_id,
      session_id,
      MIN(event_date) AS session_date,
      DATE(TIMESTAMP_MICROS(MIN(first_touch))) AS first_touch_date,
      MIN(ts) AS started_at,
      MAX(ts) AS ended_at,
      ANY_VALUE(device) AS device,
      ANY_VALUE(os) AS os,
      ANY_VALUE(browser) AS browser,
      ANY_VALUE(country) AS country,
      ANY_VALUE(source) AS source,
      ANY_VALUE(medium) AS medium,
      LOGICAL_OR(engaged_flag = '1') AS engaged,
      -- Where this visit came from: the first page view's utm_source, else its
      -- referrer's host. (source/medium above are the user's first-ever touch.)
      ARRAY_AGG(pv_source IGNORE NULLS ORDER BY ts LIMIT 1)[SAFE_OFFSET(0)] AS visit_source,
      ARRAY_AGG(pv_medium IGNORE NULLS ORDER BY ts LIMIT 1)[SAFE_OFFSET(0)] AS visit_medium,
      ARRAY_AGG(IF(event_name = 'page_view', path, NULL) IGNORE NULLS ORDER BY ts) AS raw_pages,
      ARRAY_AGG(STRUCT(
        IF(event_name = 'page_view', CONCAT('page:', path), CONCAT('event:', event_name)) AS k,
        ts AS ts
      ) ORDER BY ts LIMIT 500) AS seq
    FROM (
      SELECT
        user_pseudo_id AS user_id,
        ${PARAM('ga_session_id', 'int_value')} AS session_id,
        PARSE_DATE('%Y%m%d', event_date) AS event_date,
        user_first_touch_timestamp AS first_touch,
        event_timestamp AS ts,
        event_name,
        ${PATH_OF(PARAM('page_location'))} AS path,
        device.category AS device,
        device.operating_system AS os,
        device.web_info.browser AS browser,
        geo.country AS country,
        traffic_source.source AS source,
        traffic_source.medium AS medium,
        ${PARAM('session_engaged')} AS engaged_flag,
        IF(event_name = 'page_view', IFNULL(COALESCE(REGEXP_EXTRACT(${PARAM('page_location')}, r'[?&]utm_source=([^&#]+)'), NET.HOST(${PARAM('page_referrer')})), '(direct)'), NULL) AS pv_source,
        IF(event_name = 'page_view', COALESCE(REGEXP_EXTRACT(${PARAM('page_location')}, r'[?&]utm_medium=([^&#]+)'), IF(${PARAM('page_referrer')} IS NULL, '(none)', 'referral')), NULL) AS pv_medium
      FROM ${eventsTable(bq)}
      WHERE ${eventFilter(bq, range)}
    )
    WHERE session_id IS NOT NULL
    GROUP BY user_id, session_id
  )`;
}

// The materialized table (see rollupSql) replaces the raw scan when configured.
function sessionsSource(bq, range) {
  if (bq.sessionsTable) {
    const [project, dataset, table] = bq.sessionsTable.split('.');
    return `SELECT * FROM ${ident(project, dataset, table)}
    WHERE session_date BETWEEN DATE '${ymdToIso(range.start)}' AND DATE '${ymdToIso(range.end)}'`;
  }
  return sessionsFromEvents(bq, range);
}

function withSessions(bq, range, body, ctes = []) {
  const extra = ctes.map((cte) => `,\n${cte}`).join('');
  const left = leftOutWhere(bq);
  const source = left ? `SELECT * FROM (\n  ${sessionsSource(bq, range)}\n  ) WHERE NOT (${left})` : sessionsSource(bq, range);
  return `WITH sessions AS (\n  ${source}\n)${extra}\n${body}`;
}

// Live: everyone with an event in the last `minutes` minutes, one row each,
// from the streaming export's intraday tables (suffixes: intraday_YYYYMMDD,
// today and yesterday so a day boundary in the property's time zone is covered).
export function livePeopleSql(bq, suffixes, { minutes = 30, limit = 80 } = {}) {
  if (!suffixes.length || !suffixes.every((x) => /^intraday_\d{8}$/.test(x))) throw new Error('Invalid intraday tables');
  const left = leftOutWhere({ ...bq, sessionsTable: '' });
  return {
    sql: `WITH e AS (
  SELECT user_pseudo_id AS visitor, event_timestamp AS t, event_name,
    device.category AS device, device.web_info.browser AS browser, device.operating_system AS os,
    geo.city AS city, geo.country AS country,
    collected_traffic_source.manual_source AS src, traffic_source.source AS first_src,
    ${PARAM('page_referrer')} AS referrer,
    ${PATH_OF(PARAM('page_location'))} AS path, ${PARAM('page_title')} AS title,
    ${PARAM('session_engaged')} = '1' AS engaged_event
  FROM ${eventsTable(bq)}
  WHERE _TABLE_SUFFIX IN (${suffixes.map((x) => `'${x}'`).join(', ')})${bq.streamId ? '\n    AND stream_id = @stream_id' : ''}
    AND event_timestamp >= UNIX_MICROS(TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL ${Number(minutes)} MINUTE))
    AND user_pseudo_id IS NOT NULL
), p AS (
  SELECT visitor, DIV(MIN(t), 1000) AS first_ms, DIV(MAX(t), 1000) AS last_ms,
    ARRAY_AGG(device IGNORE NULLS ORDER BY t DESC LIMIT 1)[SAFE_OFFSET(0)] AS device,
    ARRAY_AGG(browser IGNORE NULLS ORDER BY t DESC LIMIT 1)[SAFE_OFFSET(0)] AS browser,
    ARRAY_AGG(os IGNORE NULLS ORDER BY t DESC LIMIT 1)[SAFE_OFFSET(0)] AS os,
    ARRAY_AGG(city IGNORE NULLS ORDER BY t DESC LIMIT 1)[SAFE_OFFSET(0)] AS city,
    ARRAY_AGG(country IGNORE NULLS ORDER BY t DESC LIMIT 1)[SAFE_OFFSET(0)] AS country,
    ARRAY_AGG(src IGNORE NULLS ORDER BY t LIMIT 1)[SAFE_OFFSET(0)] AS source,
    ARRAY_AGG(referrer IGNORE NULLS ORDER BY t LIMIT 1)[SAFE_OFFSET(0)] AS referrer,
    ARRAY_AGG(first_src IGNORE NULLS ORDER BY t LIMIT 1)[SAFE_OFFSET(0)] AS first_source,
    LOGICAL_OR(IFNULL(engaged_event, FALSE)) AS engaged,
    ARRAY_AGG(STRUCT(DIV(t, 1000) AS ms, event_name AS name, path, title) ORDER BY t LIMIT 60) AS events
  FROM e GROUP BY visitor
)
SELECT * FROM p${left ? `\nWHERE NOT (${left})` : ''}
ORDER BY last_ms DESC
LIMIT ${Number(limit)}`,
    params: baseParams(bq),
  };
}

// The site's leave-out rule as a condition on a session's country and engaged
// columns, or '' for none. A materialized table built before `engaged` existed
// can only be filtered by country, so then the rule is country-only.
const COUNTRY = /^[\p{L}][\p{L} .()’-]{1,59}$/u;
export function leftOutWhere(bq, { engagedColumn = !bq.sessionsTable } = {}) {
  const rule = bq.leaveOut;
  const countries = (rule?.countries || []).filter((c) => COUNTRY.test(c));
  if (!countries.length) return '';
  const where = `IFNULL(country, '') IN (${countries.map((c) => `'${c}'`).join(', ')})`;
  return rule.unengagedOnly !== false && engagedColumn ? `${where} AND NOT IFNULL(engaged, FALSE)` : where;
}

// How many sessions in the range the rule leaves out, against all of them.
export function leftOutSql(bq, range) {
  const left = leftOutWhere({ ...bq, sessionsTable: '' });
  if (!left) throw new Error('This site has no leave-out rule.');
  return {
    sql: `WITH s AS (
  SELECT ANY_VALUE(geo.country) AS country, LOGICAL_OR(${PARAM('session_engaged')} = '1') AS engaged
  FROM ${eventsTable(bq)}
  WHERE ${eventFilter(bq, range)} AND ${PARAM('ga_session_id', 'int_value')} IS NOT NULL
  GROUP BY user_pseudo_id, ${PARAM('ga_session_id', 'int_value')}
)
SELECT COUNT(*) AS total, COUNTIF(${left}) AS left_out FROM s`,
    params: baseParams(bq),
  };
}

// The raw scan filters stream_id; a materialized table was already built for one stream.
function sessionParams(bq) {
  return bq.sessionsTable ? {} : baseParams(bq);
}

/* ---------- analyses ---------- */

export function pathsSql(bq, range, { depth = 4, startPath = '', top = 12 } = {}) {
  const sql = withSessions(
    bq,
    range,
    `SELECT step, from_path, to_path, COUNT(*) AS sessions
FROM (
  SELECT i AS step, p AS from_path, IFNULL(pages[SAFE_OFFSET(i + 1)], '(exit)') AS to_path
  FROM sessions, UNNEST(pages) AS p WITH OFFSET i
  WHERE i < @depth AND (@start_path = '' OR pages[SAFE_OFFSET(0)] = @start_path)
)
GROUP BY step, from_path, to_path
QUALIFY ROW_NUMBER() OVER (PARTITION BY step ORDER BY COUNT(*) DESC) <= @top
ORDER BY step, sessions DESC`,
  );
  // Exact per-page exit rates plus the session total, from the same CTE in one job.
  const exits = withSessions(
    bq,
    range,
    `SELECT page, views, exits, total
FROM (
  SELECT p AS page, COUNT(*) AS views, COUNTIF(i = ARRAY_LENGTH(pages) - 1) AS exits
  FROM sessions, UNNEST(pages) AS p WITH OFFSET i
  WHERE @start_path = '' OR pages[SAFE_OFFSET(0)] = @start_path
  GROUP BY page
)
CROSS JOIN (
  SELECT COUNT(*) AS total FROM sessions
  WHERE ARRAY_LENGTH(pages) > 0 AND (@start_path = '' OR pages[SAFE_OFFSET(0)] = @start_path)
)
ORDER BY views DESC
LIMIT 40`,
  );
  const params = { ...sessionParams(bq), depth: clampInt(depth, 1, 8), start_path: String(startPath), top: clampInt(top, 3, 40) };
  return { sql, params, exits: { sql: exits, params: { ...sessionParams(bq), start_path: String(startPath) } } };
}

export function stepKey(step) {
  const value = String(step.value || '').trim();
  return step.kind === 'event' ? `event:${value}` : `page:${value}`;
}

// Strictly ordered, within one session: step N must happen after step N-1.
export function funnelSql(bq, range, steps) {
  if (!Array.isArray(steps) || steps.length < 2 || steps.length > 8) throw new Error('A funnel needs 2–8 steps.');
  const params = { ...sessionParams(bq) };
  const ctes = [];
  // t<i> stays NULL once a step is missed (`ts > NULL` matches nothing), so one
  // pass over the last CTE counts every step.
  steps.forEach((step, i) => {
    params[`k${i}`] = stepKey(step);
    const after = i === 0 ? '' : ` AND ts > t${i - 1}`;
    ctes.push(`f${i} AS (
  SELECT *, (SELECT MIN(ts) FROM UNNEST(seq) WHERE k = @k${i}${after}) AS t${i}
  FROM ${i === 0 ? 'sessions' : `f${i - 1}`}
)`);
  });
  const select = steps
    .map((_, i) => {
      const gap = i === 0 ? '' : `,\n  AVG((t${i} - t${i - 1}) / 1e6) AS avg_seconds_${i}`;
      return `COUNTIF(t${i} IS NOT NULL) AS step_${i}${gap}`;
    })
    .join(',\n  ');
  const sql = withSessions(bq, range, `SELECT\n  ${select}\nFROM f${steps.length - 1}`, ctes);
  return { sql, params };
}

// GA4's automatic events say nothing about intent, so funnel suggestions skip them.
export const AUTO_EVENTS = ['page_view', 'session_start', 'first_visit', 'user_engagement', 'scroll'];

// Per session: the landing page and when each other event first fired, for
// suggesting funnels. Sessions with only automatic events are left out.
export function funnelDiscoverySql(bq, range) {
  const sql = withSessions(
    bq,
    range,
    `SELECT landing, started_at, firsts FROM (
  SELECT
    pages[SAFE_OFFSET(0)] AS landing,
    started_at,
    ARRAY(
      SELECT AS STRUCT SUBSTR(k, 7) AS name, MIN(ts) AS ts
      FROM UNNEST(seq)
      WHERE STARTS_WITH(k, 'event:') AND SUBSTR(k, 7) NOT IN UNNEST(@auto_events)
      GROUP BY k
      ORDER BY ts
    ) AS firsts
  FROM sessions
)
WHERE ARRAY_LENGTH(firsts) > 0
LIMIT 20000`,
  );
  return { sql, params: { ...sessionParams(bq), auto_events: AUTO_EVENTS } };
}

// Weekly new-user cohorts by first-touch week; cell = users active N weeks later.
export function cohortsSql(bq, range) {
  const activity = `activity AS (
  SELECT DISTINCT
    user_id,
    DATE_TRUNC(first_touch_date, WEEK(MONDAY)) AS cohort,
    DATE_TRUNC(session_date, WEEK(MONDAY)) AS week
  FROM sessions
  WHERE first_touch_date BETWEEN DATE '${ymdToIso(range.start)}' AND DATE '${ymdToIso(range.end)}'
)`;
  const sql = withSessions(
    bq,
    range,
    `SELECT cohort, DATE_DIFF(week, cohort, WEEK(MONDAY)) AS week_offset, COUNT(DISTINCT user_id) AS users
FROM activity
WHERE week >= cohort
GROUP BY cohort, week_offset
ORDER BY cohort, week_offset`,
    [activity],
  );
  return { sql, params: sessionParams(bq) };
}

export function sessionsListSql(bq, range, { path = '', converted = '', limit = 50 } = {}) {
  const sql = withSessions(
    bq,
    range,
    `SELECT user_id, session_id, started_at, ended_at, device, country, source, medium,
  IFNULL(visit_source, '(direct)') AS visit_source, ${systemGroup(bq)} AS system, ${browserOf(bq)} AS browser,
  first_touch_date < session_date AS returning,
  ARRAY(SELECT p FROM UNNEST(pages) AS p WITH OFFSET o WHERE o < 30 ORDER BY o) AS pages,
  ARRAY_LENGTH(pages) AS page_count,
  ARRAY_LENGTH(seq) AS event_count,
  (SELECT COUNT(*) FROM UNNEST(seq) WHERE k = @converted) AS conversions
FROM sessions
WHERE (@path = '' OR @path IN UNNEST(pages))
  AND (@converted = '' OR EXISTS (SELECT 1 FROM UNNEST(seq) WHERE k = @converted))
ORDER BY started_at DESC
LIMIT @limit`,
  );
  return {
    sql,
    params: {
      ...sessionParams(bq),
      path: String(path),
      converted: converted ? `event:${converted}` : '',
      limit: clampInt(limit, 1, 200),
    },
  };
}

// One day's visits for the Timeline: each with its pages and own events in order
// (automatic events left out), newest first.
export function daySessionsSql(bq, range, { limit = 200 } = {}) {
  const sql = withSessions(
    bq,
    range,
    `SELECT user_id, session_id, started_at, ended_at, device, country,
  IFNULL(visit_source, '(direct)') AS visit_source, ${systemGroup(bq)} AS system, ${browserOf(bq)} AS browser,
  first_touch_date < session_date AS returning,
  ARRAY(
    SELECT AS STRUCT k, ts FROM UNNEST(seq)
    WHERE NOT STARTS_WITH(k, 'event:') OR SUBSTR(k, 7) NOT IN UNNEST(@auto_events)
    ORDER BY ts LIMIT 60
  ) AS steps
FROM sessions
ORDER BY started_at DESC
LIMIT @limit`,
  );
  return { sql, params: { ...sessionParams(bq), auto_events: AUTO_EVENTS, limit: clampInt(limit, 1, 500) } };
}

// What the sessions matching the list's filters add up to — all of them, not
// just the 100 the list shows — in one pass: totals, then the top landing pages,
// exit pages, sources, systems, browsers and countries (with how many of each
// reached the outcome, when the site has one).
export function sessionsSummarySql(bq, range, { path = '', converted = '', outcome = '', goalKeys = [] } = {}) {
  const out = EVENT_NAME.test(outcome) ? `EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}')` : 'FALSE';
  const dims = {
    landing: `IFNULL(pages[SAFE_OFFSET(0)], '(not set)')`,
    exit: `IFNULL(pages[SAFE_OFFSET(ARRAY_LENGTH(pages) - 1)], '(not set)')`,
    source: `IFNULL(visit_source, '(direct)')`,
    system: systemGroup(bq),
    browser: browserOf(bq),
    country: `IFNULL(NULLIF(country, ''), '(not set)')`,
  };
  const tops = Object.entries(dims).map(([name, expr]) =>
    `  APPROX_TOP_COUNT(${expr}, 8) AS top_${name},\n  APPROX_TOP_COUNT(IF(${out}, ${expr}, NULL), 8) AS conv_${name}`).join(',\n');
  const sql = withSessions(
    bq,
    range,
    `SELECT
  COUNT(*) AS sessions,
  COUNT(DISTINCT user_id) AS people,
  COUNTIF(first_touch_date < session_date) AS returning,
  COUNTIF(ARRAY_LENGTH(pages) <= 1) AS one_page,
  COUNTIF(ended_at - started_at < 10000000) AS quick,
  APPROX_QUANTILES(ended_at - started_at, 2)[OFFSET(1)] AS median_us,
  COUNTIF(${out}) AS converted,
  COUNTIF(${out} AND first_touch_date < session_date) AS converted_returning,
  ARRAY(
    SELECT AS STRUCT e.k AS key, COUNT(*) AS completions, COUNT(DISTINCT user_id) AS people
    FROM sessions, UNNEST(seq) AS e
    WHERE e.k IN UNNEST(@goal_keys)
    GROUP BY e.k
    ORDER BY completions DESC
  ) AS goals,
${tops}
FROM sessions
WHERE (@path = '' OR @path IN UNNEST(pages))
  AND (@converted = '' OR EXISTS (SELECT 1 FROM UNNEST(seq) WHERE k = @converted))`,
  );
  return {
    sql,
    params: { ...sessionParams(bq), path: String(path), converted: converted ? `event:${converted}` : '', goal_keys: goalKeys },
  };
}

/* ---------- raw-event analyses (event parameters only exist there) ---------- */

export function eventsCatalogSql(bq, range) {
  return {
    sql: `SELECT event_name, COUNT(*) AS events, COUNT(DISTINCT user_pseudo_id) AS users
FROM ${eventsTable(bq)}
WHERE ${eventFilter(bq, range)}
GROUP BY event_name
ORDER BY events DESC
LIMIT 100`,
    params: baseParams(bq),
  };
}

// Journeys: where a visit came from (visit_source) × the page it landed on, with how many
// went on to each of the site's goal steps and to its outcome, and the split by
// system. Reads the sessions view, so a site's leave-out rule applies. Rows with
// fewer than `min` sessions are left to Explore.
export function journeysSql(bq, range, { steps = [], outcome = '', min = 3 } = {}) {
  const names = [...new Set(steps)].filter((s) => EVENT_NAME.test(s)).slice(0, 4);
  if (!EVENT_NAME.test(outcome)) throw new Error('Journeys need an outcome event from the site’s goals.');
  const hit = (name) => `COUNTIF(EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${name}'))`;
  const converted = `EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}')`;
  const grp = systemGroup(bq);
  const sql = withSessions(
    bq,
    range,
    `SELECT IFNULL(visit_source, '(direct)') AS source, IFNULL(visit_medium, '(none)') AS medium,
  IFNULL(pages[SAFE_OFFSET(0)], '(not set)') AS landing,
  COUNT(*) AS sessions,
  COUNTIF(engaged) AS engaged,
  -- For visits that came with no referrer: where that visitor first came from
  -- (GA4's first-ever touch), so returning visitors aren't a blank.
  APPROX_TOP_COUNT(IF(visit_source IS NULL OR visit_source = '(direct)', IFNULL(source, '(direct)'), NULL), 5) AS first_sources,
  APPROX_TOP_COUNT(${grp}, 6) AS systems,
  APPROX_TOP_COUNT(IF(${converted}, ${grp}, NULL), 6) AS systems_converted,
  APPROX_TOP_COUNT(${browserOf(bq)}, 6) AS browsers,
  APPROX_TOP_COUNT(IF(${converted}, ${browserOf(bq)}, NULL), 6) AS browsers_converted,
${names.map((n, i) => `  ${hit(n)} AS step_${i},`).join('\n')}
  ${hit(outcome)} AS converted
FROM sessions
GROUP BY source, medium, landing
HAVING sessions >= @min
ORDER BY converted DESC, sessions DESC
LIMIT 60`,
  );
  return { sql, params: { ...sessionParams(bq), min: clampInt(min, 1, 1000) }, steps: names };
}

// Every visit in the period by system, with how many reached the outcome: the
// totals above the journeys, which only list combinations with `min` visits.
export function journeysSummarySql(bq, range, { outcome = '' } = {}) {
  if (!EVENT_NAME.test(outcome)) throw new Error('Journeys need an outcome event from the site’s goals.');
  const sql = withSessions(
    bq,
    range,
    `SELECT ${systemGroup(bq)} AS grp, ${browserOf(bq)} AS browser,
  COUNT(*) AS sessions,
  COUNTIF(engaged) AS engaged,
  COUNTIF(EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}')) AS converted,
  COUNTIF(visit_source IS NULL OR visit_source = '(direct)') AS no_referrer
FROM sessions
GROUP BY grp, browser
ORDER BY sessions DESC`,
  );
  return { sql, params: sessionParams(bq) };
}

// The routes people take: where they came from, the page they landed on, and
// the pages they went to next (up to four), one row per route. `converted`
// counts the sessions on that route that reached the site's outcome.
export function routesSql(bq, range, { outcome = '', limit = 40 } = {}) {
  if (!EVENT_NAME.test(outcome)) throw new Error('Routes need an outcome event from the site’s goals.');
  const sql = withSessions(
    bq,
    range,
    `SELECT source, SPLIT(route, '|') AS path, COUNT(*) AS sessions, COUNTIF(converted) AS converted
FROM (
  SELECT IFNULL(visit_source, '(direct)') AS source,
    ARRAY_TO_STRING(ARRAY(SELECT p FROM UNNEST(pages) AS p WITH OFFSET o WHERE o < 4 ORDER BY o), '|') AS route,
    EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}') AS converted
  FROM sessions
  WHERE ARRAY_LENGTH(pages) > 0
)
GROUP BY source, route
ORDER BY sessions DESC
LIMIT @limit`,
  );
  return { sql, params: { ...sessionParams(bq), limit: clampInt(limit, 5, 200) } };
}

// Who gets there: the same ordered steps, counted per source / system / browser
// / country, so one segment's route through the goal can be compared with the
// average. Rows: { name, sessions, converted, steps: [n per step] }.
export function segmentsSql(bq, range, { by = 'source', steps = [], outcome = '', limit = 12 } = {}) {
  if (!EVENT_NAME.test(outcome)) throw new Error('Who gets there needs an outcome event from the site’s goals.');
  const clean = (Array.isArray(steps) ? steps : [])
    .map((s) => ({ kind: s.kind === 'event' ? 'event' : 'page', value: String(s.value || '').trim().slice(0, 200) }))
    .filter((s) => s.value)
    .slice(0, 8);
  if (clean.length < 2) throw new Error('Who gets there needs at least two funnel steps.');
  const dims = {
    source: `IFNULL(visit_source, '(direct)')`,
    system: systemGroup(bq),
    browser: browserOf(bq),
    country: `IFNULL(NULLIF(country, ''), '(not set)')`,
  };
  const dim = dims[by];
  if (!dim) throw new Error('Pick source, system, browser or country.');
  const params = { ...sessionParams(bq), limit: clampInt(limit, 3, 40) };
  const ctes = [];
  clean.forEach((step, i) => {
    params[`k${i}`] = stepKey(step);
    const after = i === 0 ? '' : ` AND ts > t${i - 1}`;
    ctes.push(`f${i} AS (
  SELECT *, (SELECT MIN(ts) FROM UNNEST(seq) WHERE k = @k${i}${after}) AS t${i}
  FROM ${i === 0 ? 'sessions' : `f${i - 1}`}
)`);
  });
  const cols = clean.map((_, i) => `,\n  COUNTIF(t${i} IS NOT NULL) AS step_${i}`).join('');
  const sql = withSessions(
    bq,
    range,
    `SELECT ${dim} AS name,
  COUNT(*) AS sessions,
  COUNTIF(EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}')) AS converted,
  SUM(COUNT(*)) OVER () AS all_sessions,
  SUM(COUNTIF(EXISTS(SELECT 1 FROM UNNEST(seq) WHERE k = 'event:${outcome}'))) OVER () AS all_converted${cols}
FROM f${clean.length - 1}
GROUP BY name
ORDER BY sessions DESC
LIMIT @limit`,
    ctes,
  );
  return { sql, params, steps: clean };
}

// Whether the sessions source has the `os` and `browser` columns. Raw events
// always do; a rollup only when Studio built it after they were added (it
// records the table in `systemTable`). An older or hand-entered table doesn't.
function hasSystem(bq) {
  return !bq.sessionsTable || bq.systemTable === bq.sessionsTable;
}

// A session's browser as GA4 names it.
function browserOf(bq) {
  return hasSystem(bq) ? `IFNULL(NULLIF(browser, ''), '(not set)')` : `'(not set)'`;
}

// A session's system, named like the leavers' groups. A rollup table built
// before `os` existed only knows the device category.
function systemGroup(bq) {
  const phone = `IFNULL(device, '') IN ('mobile', 'tablet')`;
  if (!hasSystem(bq)) return `IF(${phone}, 'Phones and tablets', 'Computers')`;
  return `CASE
    WHEN ${phone} THEN 'Phones and tablets'
    WHEN os = 'Chrome OS' THEN 'Chromebooks'
    WHEN os IN ('Macintosh', 'macOS') THEN 'Mac'
    WHEN os = 'Windows' THEN 'Windows'
    WHEN os = 'Linux' THEN 'Linux'
    ELSE 'Other'
  END`;
}

// Who reached a step but didn't convert, grouped by what they were on. Steps and
// the outcome are the site's own goal events (its config), named in the SQL, so
// they must be plain event names. Rows: { grp, step, n, quick, converted } —
// step '' is the group's total; quick = left within 10 seconds of landing.
export const LEAVER_GROUPS = ['Phones and tablets', 'Chromebooks', 'Mac', 'Windows', 'Linux', 'Other'];
const EVENT_NAME = /^[A-Za-z][\w]{0,39}$/;

export function leaversSql(bq, range, { steps = [], outcome = '' } = {}) {
  const names = [...new Set(steps)].filter((s) => EVENT_NAME.test(s)).slice(0, 4);
  if (!names.length || !EVENT_NAME.test(outcome)) throw new Error('Leavers need step events and an outcome event from the site’s goals.');
  const list = names.map((n) => `'${n}'`).join(', ');
  const left = leftOutWhere({ ...bq, sessionsTable: '' });
  const sql = `WITH e AS (
  SELECT CONCAT(user_pseudo_id, '.', CAST(${PARAM('ga_session_id', 'int_value')} AS STRING)) AS sid,
    event_name, event_timestamp AS ts, device.category AS device, device.operating_system AS os,
    geo.country AS country, ${PARAM('session_engaged')} AS engaged_flag
  FROM ${eventsTable(bq)}
  WHERE ${eventFilter(bq, range)} AND ${PARAM('ga_session_id', 'int_value')} IS NOT NULL
),
raw AS (
  SELECT sid,
    CASE
      WHEN ANY_VALUE(device) IN ('mobile', 'tablet') THEN 'Phones and tablets'
      WHEN ANY_VALUE(os) = 'Chrome OS' THEN 'Chromebooks'
      WHEN ANY_VALUE(os) IN ('Macintosh', 'macOS') THEN 'Mac'
      WHEN ANY_VALUE(os) = 'Windows' THEN 'Windows'
      WHEN ANY_VALUE(os) = 'Linux' THEN 'Linux'
      ELSE 'Other'
    END AS grp,
    MAX(ts) - MIN(ts) AS span,
    COUNTIF(event_name IN (${list})) > 0 AS reached,
    COUNTIF(event_name = '${outcome}') > 0 AS converted,
    ARRAY_AGG(DISTINCT IF(event_name IN (${list}), event_name, NULL) IGNORE NULLS) AS hit,
    ANY_VALUE(country) AS country,
    LOGICAL_OR(engaged_flag = '1') AS engaged
  FROM e
  GROUP BY sid
),
s AS (SELECT * FROM raw${left ? ` WHERE NOT (${left})` : ''}
)
SELECT grp, '' AS step, COUNTIF(reached AND NOT converted) AS n,
  COUNTIF(reached AND NOT converted AND span < 10000000) AS quick, COUNTIF(reached AND converted) AS converted
FROM s GROUP BY grp
UNION ALL
SELECT grp, step, COUNT(*) AS n, 0 AS quick, 0 AS converted
FROM s, UNNEST(hit) AS step
WHERE reached AND NOT converted
GROUP BY grp, step`;
  return { sql, params: baseParams(bq) };
}

export function eventDetailSql(bq, range, eventName) {
  const params = { ...baseParams(bq), event_name: String(eventName) };
  return {
    keys: {
      sql: `SELECT p.key AS key, COUNT(*) AS events,
  COUNT(DISTINCT COALESCE(p.value.string_value, CAST(p.value.int_value AS STRING),
    CAST(p.value.double_value AS STRING), CAST(p.value.float_value AS STRING))) AS distinct_values
FROM ${eventsTable(bq)}, UNNEST(event_params) AS p
WHERE ${eventFilter(bq, range)} AND event_name = @event_name
GROUP BY key
ORDER BY events DESC
LIMIT 60`,
      params,
    },
    trend: {
      sql: `SELECT event_date AS date, COUNT(*) AS events, COUNT(DISTINCT user_pseudo_id) AS users
FROM ${eventsTable(bq)}
WHERE ${eventFilter(bq, range)} AND event_name = @event_name
GROUP BY date
ORDER BY date`,
      params,
    },
  };
}

export function paramBreakdownSql(bq, range, eventName, key) {
  return {
    sql: `SELECT
  COALESCE(p.value.string_value, CAST(p.value.int_value AS STRING),
    CAST(p.value.double_value AS STRING), CAST(p.value.float_value AS STRING), '(not set)') AS value,
  COUNT(*) AS events,
  COUNT(DISTINCT user_pseudo_id) AS users
FROM ${eventsTable(bq)}, UNNEST(event_params) AS p
WHERE ${eventFilter(bq, range)} AND event_name = @event_name AND p.key = @param_key
GROUP BY value
ORDER BY events DESC
LIMIT 50`,
    params: { ...baseParams(bq), event_name: String(eventName), param_key: String(key) },
  };
}

/* ---------- console + rollup ---------- */

// {{events}}, {{sessions}}, {{range}}, {{start}} and {{end}} expand so console queries prune by default.
// {{range}} is the full table filter (daily tables, or intraday ones where no daily table exists).
export function expandConsoleSql(bq, range, sql) {
  const text = String(sql || '').trim().replace(/;\s*$/, '');
  if (!text) throw new Error('Write a query first.');
  const expanded = text
    .replaceAll('{{events}}', eventsTable(bq))
    .replaceAll('{{range}}', `(${eventFilter(bq, range, { stream: false })})`)
    .replaceAll('{{start}}', `'${range.start}'`)
    .replaceAll('{{end}}', `'${range.end}'`);
  if (expanded.includes('{{sessions}}')) {
    return { sql: withSessions(bq, range, expanded.replaceAll('{{sessions}}', 'sessions')), params: sessionParams(bq) };
  }
  return { sql: expanded, params: bq.streamId && expanded.includes('@stream_id') ? baseParams(bq) : {} };
}

export function rollupTarget(bq, propertyHint = '') {
  const suffix = (bq.dataset.replace(/^analytics_/, '') || propertyHint).replace(/[^A-Za-z0-9_]/g, '_');
  return { project: bq.billingProject, dataset: `sitelens_${suffix}`, table: 'sessions' };
}

export function rollupSql(bq, range) {
  const target = rollupTarget(bq);
  return {
    target,
    sql: `CREATE OR REPLACE TABLE ${ident(target.project, target.dataset, target.table)}
PARTITION BY session_date
CLUSTER BY user_id
OPTIONS (description = 'Kauzl sessions rollup ${range.startDate} → ${range.endDate}')
AS
${sessionsFromEvents(bq, range)}`,
    params: baseParams(bq),
  };
}

function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}
