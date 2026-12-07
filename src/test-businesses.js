// Two test businesses for trying AI Calling outside Pakistan (owner request, 8 Dec 2026):
// "Test Cafe New York" (US) and "Test Cafe London" (UK). Created once at start, owned by the
// super admin (role admin, so they show in the super admin's business list), with a small menu.
// Slugs start with "mkqa-", so the public business directory never lists them.
// Nothing is bought: a phone number is quoted and bought only when the owner confirms the price.
import { saveProfile } from './bookings.js';

export const TEST_BUSINESSES = Object.freeze([
  { name: 'Test Cafe New York', slug: 'mkqa-cafe-ny', country: 'US', currency: 'USD', timezone: 'America/New_York',
    menu: [['Cappuccino', 'Hot coffee with milk foam', 450, 'Drinks'], ['Iced Latte', 'Cold coffee with milk', 520, 'Drinks'],
      ['Chicken Sandwich', 'Grilled chicken, lettuce, mayo', 1150, 'Food'], ['Cheese Burger', 'Beef patty, cheddar, fries', 1399, 'Food']] },
  { name: 'Test Cafe London', slug: 'mkqa-cafe-london', country: 'GB', currency: 'GBP', timezone: 'Europe/London',
    menu: [['Flat White', 'Espresso with steamed milk', 350, 'Drinks'], ['English Breakfast Tea', 'Pot of black tea', 280, 'Drinks'],
      ['Chicken Wrap', 'Grilled chicken, salad, garlic sauce', 795, 'Food'], ['Fish and Chips', 'Battered cod, chips, peas', 1250, 'Food']] },
]);

const SETTINGS_SQL = `CREATE TABLE IF NOT EXISTS app_settings (
 setting_key VARCHAR(80) NOT NULL PRIMARY KEY,
 setting_value TEXT NULL,
 updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4`;
const MARKER = 'qa_test_businesses_v1';

/** One-time: create the test businesses (additive inserts only; existing slugs are left as they are). */
export async function ensureTestBusinesses(pool, { log = console, profile = saveProfile } = {}) {
  await pool.query(SETTINGS_SQL);
  const [done] = await pool.query('SELECT setting_value FROM app_settings WHERE setting_key=?', [MARKER]);
  if (done.length) return { skipped: 'done' };
  const [admins] = await pool.query("SELECT id FROM users WHERE platform_role='super_admin' ORDER BY id LIMIT 1");
  if (!admins.length) return { skipped: 'no super admin' };
  const ownerId = admins[0].id;
  const created = [], existing = [];
  for (const b of TEST_BUSINESSES) {
    const [found] = await pool.query('SELECT id FROM restaurants WHERE slug=? LIMIT 1', [b.slug]);
    if (found.length) { existing.push(b.slug); continue; }
    let connection;
    try {
      connection = await pool.getConnection();
      await connection.beginTransaction();
      const [restaurant] = await connection.execute('INSERT INTO restaurants(name,slug,country_code,currency,locale,website_assistant_provisioned) VALUES (?,?,?,?,?,1)', [b.name, b.slug, b.country, b.currency, 'en']);
      await connection.execute("INSERT INTO restaurant_members(restaurant_id,user_id,role) VALUES (?,?,'admin')", [restaurant.insertId, ownerId]);
      for (const [name, description, price, category] of b.menu)
        await connection.execute('INSERT INTO menu_items (restaurant_id,name,description,price_minor,category,image_url) VALUES (?,?,?,?,?,?)', [restaurant.insertId, name, description, price, category, '']);
      await connection.commit();
      created.push({ slug: b.slug, id: restaurant.insertId });
      await profile(pool, restaurant.insertId, { category: 'restaurant', timezone: b.timezone }).catch(error => log.warn?.('test business profile skipped: ' + (error?.code || error?.message)));
    } catch (error) {
      if (connection) await connection.rollback().catch(() => {});
      log.warn?.('test business ' + b.slug + ' not created: ' + (error?.code || error?.message));
      return { created, existing, failed: b.slug };
    } finally { connection?.release(); }
  }
  await pool.query('INSERT IGNORE INTO app_settings (setting_key,setting_value) VALUES (?,?)', [MARKER, JSON.stringify({ created, existing, at: new Date().toISOString() })]);
  return { created, existing };
}
