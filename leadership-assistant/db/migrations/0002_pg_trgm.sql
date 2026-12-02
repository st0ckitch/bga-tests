-- Trigram similarity for fuzzy name search (lib/data/search.ts).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS students_name_trgm_idx ON school.students USING gin (lower(full_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS staff_name_trgm_idx ON school.staff USING gin (lower(full_name) gin_trgm_ops);
