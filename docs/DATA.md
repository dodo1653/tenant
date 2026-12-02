# Data

One SQLite database inside the `Building` Durable Object.

```sql
CREATE TABLE units (
  n INTEGER PRIMARY KEY AUTOINCREMENT,     -- unit number; 1 is the landlord's, tenants start at 2
  mint TEXT UNIQUE, pool TEXT, wallet TEXT,
  name TEXT, symbol TEXT, image TEXT, brief TEXT, launcher TEXT, sig TEXT,
  landlord INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',           -- pending → alive → evicted   (or pending → refused)
  born INTEGER, nextWake INTEGER DEFAULT 0, wakes INTEGER DEFAULT 0,
  balance REAL DEFAULT 0, rentPaid REAL DEFAULT 0, feesIn REAL DEFAULT 0, boughtSol REAL DEFAULT 0, burned REAL DEFAULT 0,
  mc REAL DEFAULT 0, progress REAL DEFAULT 0, migrated INTEGER DEFAULT 0,
  lastThought TEXT DEFAULT '', lastAt INTEGER DEFAULT 0, notes TEXT DEFAULT '',
  evictedAt INTEGER, lastWords TEXT, reason TEXT
);
CREATE TABLE wallets (pub TEXT PRIMARY KEY, idx INTEGER, heldBy TEXT, heldUntil INTEGER DEFAULT 0, mint TEXT);
CREATE TABLE log   (id INTEGER PRIMARY KEY AUTOINCREMENT, n INTEGER, at INTEGER, kind TEXT, text TEXT, sig TEXT, amt REAL);
CREATE TABLE notes (id INTEGER PRIMARY KEY AUTOINCREMENT, n INTEGER, at INTEGER, handle TEXT, text TEXT, ip TEXT, reply TEXT, repliedAt INTEGER);
CREATE TABLE meta  (k TEXT PRIMARY KEY, v TEXT);
```

- `wallets.idx` is the derivation index of the key in the keeper (`sha256(seed:idx)`). `mint` is set once leased and cleared if the lease is refused. `heldBy` / `heldUntil` is a 30-minute reservation for a launching wallet.
- `notes.ip` is `sha256(ip + "|tenant")`, first 8 bytes, used only for the 90-second limit.

## Unit lifecycle

```
reserve ──► (launch lands) ──► lease: pending ──► keeper verifies on chain ──► alive ──► … wakes … ──► evicted
                                       │                                         ▲
                                       └──► refused (wallet back in the stock)   └── first wake 60 s after verification
```

## The site's view

`statusOf()` in `site/app.js` adds one display state: an alive tenant with under 6 hours of runway reads **Rent due** and its window flickers. In the building grid a window is lit while its unit is alive, struck through red when evicted, and dashed while moving in.
