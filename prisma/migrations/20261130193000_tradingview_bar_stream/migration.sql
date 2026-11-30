CREATE INDEX "TradingViewEvent_userId_event_symbol_tf_barTime_idx"
ON "TradingViewEvent"("userId", "event", "symbol", "tf", "barTime");
