-- Run on the ERP database before deploying the updated Sales Issue code.
SET @hkc_source_batch_sql = IF(
  EXISTS(SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE()
    AND TABLE_NAME = 'stock_movements' AND COLUMN_NAME = 'source_batch_id'),
  'DO 0',
  'ALTER TABLE stock_movements ADD COLUMN source_batch_id VARCHAR(255) DEFAULT NULL'
);
PREPARE hkc_source_batch_upgrade FROM @hkc_source_batch_sql;
EXECUTE hkc_source_batch_upgrade;
DEALLOCATE PREPARE hkc_source_batch_upgrade;
