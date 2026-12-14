-- Select hkc_trading before importing. Existing HKC Docs keep a blank Bill Number.
SET @hkc_bill_number_sql = IF(
  EXISTS(
    SELECT 1
    FROM information_schema.COLUMNS
    WHERE TABLE_SCHEMA = DATABASE()
      AND TABLE_NAME = 'hkc_doc_records'
      AND COLUMN_NAME = 'bill_number'
  ),
  'DO 0',
  'ALTER TABLE `hkc_doc_records` ADD COLUMN `bill_number` VARCHAR(100) DEFAULT NULL'
);

PREPARE hkc_bill_number_upgrade FROM @hkc_bill_number_sql;
EXECUTE hkc_bill_number_upgrade;
DEALLOCATE PREPARE hkc_bill_number_upgrade;
