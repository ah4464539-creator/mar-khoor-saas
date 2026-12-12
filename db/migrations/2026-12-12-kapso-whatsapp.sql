-- Workstream: connect WhatsApp through Kapso (src/kapso.js). Additive: two new tables, nothing existing is
-- changed. Applied by npm run migrate; the app also creates them on first use.
CREATE TABLE IF NOT EXISTS kapso_customers (
 restaurant_id BIGINT UNSIGNED NOT NULL PRIMARY KEY,
 customer_id VARCHAR(64) NOT NULL,
 setup_link_id VARCHAR(64) NULL,
 setup_link_created_at TIMESTAMP NULL DEFAULT NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY uq_kapso_customer (customer_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE IF NOT EXISTS whatsapp_kapso_numbers (
 phone_number_id VARCHAR(64) NOT NULL PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 customer_id VARCHAR(64) NOT NULL,
 display_phone_number VARCHAR(40) NULL,
 verified_name VARCHAR(200) NULL,
 webhook_id VARCHAR(64) NULL,
 connected_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 KEY ix_wkn_restaurant (restaurant_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
