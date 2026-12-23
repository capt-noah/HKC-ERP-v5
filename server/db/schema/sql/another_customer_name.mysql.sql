-- Apply once before deploying the application version that uses these fields.
-- Existing rows retain NULL and continue to display their existing customer.
ALTER TABLE sales_orders ADD COLUMN another_customer_name VARCHAR(255) NULL AFTER customer_name;
ALTER TABLE sales_issues ADD COLUMN another_customer_name VARCHAR(255) NULL AFTER customer_name;
