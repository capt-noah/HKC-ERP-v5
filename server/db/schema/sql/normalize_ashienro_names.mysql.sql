-- Targeted rename for the six product IDs verified in the Dec 22 ERP export.
-- Apply to the intended ERP database. Safe to rerun. No schema or stock changes.
CREATE TEMPORARY TABLE hkc_ashienro_name_map (
  product_id VARCHAR(191) PRIMARY KEY,
  sku VARCHAR(255) NOT NULL,
  old_name VARCHAR(255) NOT NULL,
  canonical_name VARCHAR(255) NOT NULL
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

INSERT INTO hkc_ashienro_name_map (product_id, sku, old_name, canonical_name) VALUES
  ('P-1788860199689', 'ASH-ALL260448', 'ASHIENRO BH', 'ASHIENRO BH'),
  ('P-1788919771878', 'ASH-ALL26041', 'ASHINERO 10% ORAL', 'ASHIENRO 10%'),
  ('P-1791361012096', 'ASH-ALL26084', 'ASHIENRO 10%', 'ASHIENRO 10%'),
  ('P-1791364508749', 'ASH-ALL26048', 'ASHIENRO-BH', 'ASHIENRO BH'),
  ('P-1791364630141', 'ASH-ALL26071', 'ASHIENRO-BH', 'ASHIENRO BH'),
  ('P-1795243537351-ufsy', 'ASH-ALL260448-WH3', 'ASHIENRO BH', 'ASHIENRO BH');

START TRANSACTION;

SELECT p.id, p.sku, p.name FROM pharma_products p
JOIN hkc_ashienro_name_map m ON m.product_id = p.id
FOR UPDATE;

-- If any product is missing or differs from the reviewed mapping, perform no updates.
SELECT COUNT(*) INTO @hkc_ashienro_matches
FROM hkc_ashienro_name_map m
JOIN pharma_products p ON p.id = m.product_id
  AND BINARY p.sku = BINARY m.sku
  AND (BINARY p.name = BINARY m.old_name OR BINARY p.name = BINARY m.canonical_name);

UPDATE pharma_products p
JOIN hkc_ashienro_name_map m ON m.product_id = p.id
SET p.name = m.canonical_name,
    p.generic_name = CASE WHEN BINARY p.generic_name = BINARY m.old_name THEN m.canonical_name ELSE p.generic_name END,
    p.description = CASE WHEN BINARY p.description = BINARY m.old_name THEN m.canonical_name ELSE p.description END
WHERE @hkc_ashienro_matches = 6
  AND BINARY m.old_name <> BINARY m.canonical_name
  AND (BINARY p.name = BINARY m.old_name OR BINARY p.generic_name = BINARY m.old_name OR BINARY p.description = BINARY m.old_name);

SET @hkc_ashienro_products_updated = ROW_COUNT();

UPDATE sales_issue_items item
JOIN sales_issues issue ON issue.id = item.sales_issue_id
JOIN hkc_ashienro_name_map m ON m.product_id = COALESCE(NULLIF(item.product_id, ''), item.item_id)
SET item.item_name = m.canonical_name
WHERE @hkc_ashienro_matches = 6 AND UPPER(issue.status) = 'DRAFT'
  AND BINARY item.item_name = BINARY m.old_name AND BINARY m.old_name <> BINARY m.canonical_name;

SET @hkc_ashienro_drafts_updated = ROW_COUNT();

COMMIT;

SELECT CASE WHEN @hkc_ashienro_matches = 6 THEN 'Applied'
            ELSE 'No changes: product IDs, SKUs or names differ from the reviewed mapping' END AS result,
       @hkc_ashienro_products_updated AS product_rows_updated,
       @hkc_ashienro_drafts_updated AS draft_issue_lines_updated;
DROP TEMPORARY TABLE hkc_ashienro_name_map;
