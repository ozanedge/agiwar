CREATE TABLE matches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first TEXT NOT NULL UNIQUE,
  second TEXT UNIQUE,
  seed INTEGER NOT NULL,
  started INTEGER,
  seen0 INTEGER NOT NULL,
  seen1 INTEGER
);
--> statement-breakpoint
CREATE TABLE orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game INTEGER NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player INTEGER NOT NULL,
  nonce TEXT NOT NULL,
  stamp INTEGER NOT NULL,
  payload TEXT NOT NULL,
  UNIQUE(game, player, nonce)
);
--> statement-breakpoint
CREATE INDEX by_game ON orders(game, id);
