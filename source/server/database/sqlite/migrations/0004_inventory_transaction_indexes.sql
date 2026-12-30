CREATE INDEX IF NOT EXISTS idx_stocktake_order_status ON stocktake_order(status);
CREATE INDEX IF NOT EXISTS idx_stocktake_item_product_order ON stocktake_item(product_id, stocktake_id);
CREATE INDEX IF NOT EXISTS idx_stock_adjustment_order_product ON stock_adjustment(stocktake_id, product_id);
