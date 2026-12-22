-- Read-only PowerCircle schema fingerprint for Prisma baseline review.
-- Run against the target database and a fresh database built from the same
-- checked-in migrations. No application rows or credentials are read.
-- Automatic NOT NULL constraint names contain PostgreSQL table OIDs and differ
-- between database versions; normalize only those names, not user constraints.
WITH columns AS (
  SELECT table_name, ordinal_position, column_name, data_type, udt_name, is_nullable,
         column_default, character_maximum_length, numeric_precision, numeric_scale,
         datetime_precision
  FROM information_schema.columns
  WHERE table_schema = 'public' AND table_name <> '_prisma_migrations'
), constraints AS (
  SELECT tc.table_name,
         CASE WHEN tc.constraint_type = 'CHECK'
                   AND tc.constraint_name ~ '^[0-9]+_[0-9]+_[0-9]+_not_null$'
              THEN 'auto_not_null' ELSE tc.constraint_name END AS constraint_name,
         tc.constraint_type,
         coalesce(kcu.column_name, '') AS column_name,
         coalesce(kcu.ordinal_position::text, '') AS ordinal_position,
         coalesce(rc.delete_rule, '') AS delete_rule,
         coalesce(rc.update_rule, '') AS update_rule
  FROM information_schema.table_constraints tc
  LEFT JOIN information_schema.key_column_usage kcu
    ON kcu.constraint_catalog = tc.constraint_catalog
   AND kcu.constraint_schema = tc.constraint_schema
   AND kcu.constraint_name = tc.constraint_name
   AND kcu.table_name = tc.table_name
  LEFT JOIN information_schema.referential_constraints rc
    ON rc.constraint_catalog = tc.constraint_catalog
   AND rc.constraint_schema = tc.constraint_schema
   AND rc.constraint_name = tc.constraint_name
  WHERE tc.table_schema = 'public' AND tc.table_name <> '_prisma_migrations'
), indexes AS (
  SELECT tablename, indexname, indexdef
  FROM pg_indexes
  WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
), rows AS (
  SELECT 'column' AS kind, table_name AS object, columns::text AS body FROM columns
  UNION ALL
  SELECT 'constraint', table_name,
         constraint_name || '|' || constraint_type || '|' || column_name || '|' ||
         ordinal_position || '|' || delete_rule || '|' || update_rule
  FROM constraints
  UNION ALL
  SELECT 'index', tablename, indexname || '|' || indexdef FROM indexes
)
SELECT count(*) AS object_count,
       md5(string_agg(kind || '|' || object || '|' || body,
                      E'\n' ORDER BY kind, object, body)) AS schema_fingerprint
FROM rows;
