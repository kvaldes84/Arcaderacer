CREATE TABLE IF NOT EXISTS high_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  mode TEXT NOT NULL,
  initials TEXT NOT NULL CHECK (length(initials) = 3 AND initials GLOB '[A-Z][A-Z][A-Z]'),
  date TEXT NOT NULL,
  score INTEGER NOT NULL CHECK (score >= 0)
);
CREATE INDEX IF NOT EXISTS high_scores_board_order
  ON high_scores (mode, score DESC, date ASC);
