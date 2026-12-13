-- Returns and refunds for orders (src/order-refunds.js). Also created on first use.
CREATE TABLE IF NOT EXISTS order_refunds (
 id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
 restaurant_id BIGINT UNSIGNED NOT NULL,
 order_id BIGINT UNSIGNED NOT NULL,
 status ENUM('requested','refunded','declined') NOT NULL,
 amount_minor BIGINT UNSIGNED NOT NULL DEFAULT 0,
 reason VARCHAR(40) NOT NULL,
 note VARCHAR(500) NULL,
 method VARCHAR(20) NULL,
 requested_by ENUM('owner','customer') NOT NULL,
 actor_user_id BIGINT UNSIGNED NULL,
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
 decided_at TIMESTAMP NULL DEFAULT NULL,
 KEY ix_refunds_restaurant (restaurant_id, status, created_at),
 KEY ix_refunds_order (order_id),
 FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
