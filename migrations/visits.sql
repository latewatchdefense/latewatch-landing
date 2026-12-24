CREATE TABLE IF NOT EXISTS visits_by_country (site TEXT NOT NULL, country TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, first_visit_at TEXT NOT NULL, PRIMARY KEY (site, country));
