CREATE TABLE IF NOT EXISTS metadata(key TEXT PRIMARY KEY,value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, version TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS versions(book TEXT, version TEXT, metadata TEXT NOT NULL,
 PRIMARY KEY(book,version));
CREATE TABLE IF NOT EXISTS passages(rowid INTEGER PRIMARY KEY, book TEXT NOT NULL,
 version TEXT NOT NULL, id TEXT NOT NULL, ordinal INTEGER NOT NULL, section TEXT NOT NULL,
 text TEXT NOT NULL, locator TEXT NOT NULL, UNIQUE(book,version,id));
CREATE INDEX IF NOT EXISTS passage_order ON passages(book,version,ordinal);
CREATE TABLE IF NOT EXISTS source_nodes(book TEXT,version TEXT,id TEXT,parent TEXT,
 position INTEGER NOT NULL,end_position INTEGER NOT NULL,kind TEXT NOT NULL,metadata TEXT NOT NULL,
 PRIMARY KEY(book,version,id));
CREATE INDEX IF NOT EXISTS source_node_order ON source_nodes(book,version,position);
CREATE VIRTUAL TABLE IF NOT EXISTS passage_search USING fts5(text, tokenize='porter unicode61');
