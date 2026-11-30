-- User-scoped TradingView credentials and persistent webhook event history.
CREATE TABLE "TradingViewConnection" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" DATETIME,
    "revokedAt" DATETIME,
    CONSTRAINT "TradingViewConnection_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TradingViewConnection_userId_key" ON "TradingViewConnection"("userId");
CREATE UNIQUE INDEX "TradingViewConnection_tokenHash_key" ON "TradingViewConnection"("tokenHash");
CREATE INDEX "TradingViewConnection_revokedAt_idx" ON "TradingViewConnection"("revokedAt");

CREATE TABLE "TradingViewEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "eventKey" TEXT NOT NULL,
    "event" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "tf" TEXT NOT NULL,
    "preset" TEXT,
    "dir" INTEGER NOT NULL DEFAULT 0,
    "price" REAL NOT NULL,
    "stop" REAL,
    "htfBias" INTEGER,
    "atr" REAL,
    "barTime" REAL,
    "setupId" TEXT,
    "details" TEXT,
    "receivedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TradingViewEvent_userId_fkey"
      FOREIGN KEY ("userId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "TradingViewEvent_userId_eventKey_key" ON "TradingViewEvent"("userId", "eventKey");
CREATE INDEX "TradingViewEvent_userId_receivedAt_idx" ON "TradingViewEvent"("userId", "receivedAt");
CREATE INDEX "TradingViewEvent_userId_symbol_receivedAt_idx" ON "TradingViewEvent"("userId", "symbol", "receivedAt");
