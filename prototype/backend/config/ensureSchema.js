const pool = require("./db");

async function ensureSchema() {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(`
      CREATE TABLE IF NOT EXISTS users (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        phone_number TEXT,
        is_admin BOOLEAN NOT NULL DEFAULT false,
        premium_status BOOLEAN NOT NULL DEFAULT false,
        premium_expires_at TIMESTAMPTZ,
        messages_sent_count INT NOT NULL DEFAULT 0,
        roles TEXT[] NOT NULL DEFAULT ARRAY['user']::TEXT[],
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS stores (
        id SERIAL PRIMARY KEY,
        owner_id INT REFERENCES users(id) ON DELETE SET NULL,
        store_name TEXT NOT NULL,
        category TEXT,
        address TEXT,
        state TEXT,
        country TEXT,
        delivery_available BOOLEAN NOT NULL DEFAULT false,
        latitude NUMERIC,
        longitude NUMERIC,
        phone_number TEXT,
        verified BOOLEAN NOT NULL DEFAULT false,
        is_suspended BOOLEAN NOT NULL DEFAULT false,
        subscription_tier INT NOT NULL DEFAULT 1,
        subscription_status TEXT NOT NULL DEFAULT 'inactive',
        subscription_expires_at TIMESTAMPTZ,
        image_url TEXT,
        header_images JSONB NOT NULL DEFAULT '[]'::jsonb,
        description TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        id SERIAL PRIMARY KEY,
        store_id INT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        product_name TEXT NOT NULL,
        category TEXT,
        description TEXT,
        image_url TEXT,
        tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS product_variants (
        id SERIAL PRIMARY KEY,
        product_id INT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        variant_name TEXT,
        price NUMERIC(10,2) NOT NULL,
        unit_count INT NOT NULL DEFAULT 1,
        stock_quantity INT NOT NULL DEFAULT 0,
        in_stock BOOLEAN NOT NULL DEFAULT true,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS product_images (
        id SERIAL PRIMARY KEY,
        product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        image_url TEXT NOT NULL,
        public_id TEXT,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS saved_stores (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store_id INT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS conversations (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store_id INT NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
        user_last_read_at TIMESTAMPTZ,
        owner_last_read_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS messages (
        id SERIAL PRIMARY KEY,
        conversation_id INT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
        sender_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        receiver_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS payment_transactions (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store_id INT REFERENCES stores(id) ON DELETE SET NULL,
        purpose TEXT NOT NULL DEFAULT 'pro_subscription',
        provider TEXT NOT NULL,
        reference TEXT NOT NULL,
        provider_reference TEXT,
        amount_kobo INT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'NGN',
        status TEXT NOT NULL DEFAULT 'initialized',
        checkout_url TEXT,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        paid_at TIMESTAMPTZ,
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    // One live reset code per account; only a keyed hash is stored.
    await client.query(`
      CREATE TABLE IF NOT EXISTS password_reset_codes (
        user_id INT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        code_hash TEXT NOT NULL,
        attempts INT NOT NULL DEFAULT 0,
        send_count INT NOT NULL DEFAULT 1,
        window_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        expires_at TIMESTAMPTZ NOT NULL
      );
    `);

    // Chat safety: who blocked whom, and reports for admins to review.
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_blocks (
        blocker_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (blocker_id, blocked_id)
      );

      CREATE TABLE IF NOT EXISTS chat_reports (
        id SERIAL PRIMARY KEY,
        reporter_id INT REFERENCES users(id) ON DELETE SET NULL,
        reported_user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        store_id INT,
        conversation_id INT,
        reason TEXT NOT NULL,
        details TEXT,
        messages JSONB NOT NULL DEFAULT '[]'::JSONB,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );

      CREATE UNIQUE INDEX IF NOT EXISTS chat_reports_one_open_per_chat
        ON chat_reports (reporter_id, conversation_id)
        WHERE status = 'open';
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider TEXT NOT NULL,
        provider_subscription_id TEXT,
        reference TEXT NOT NULL,
        amount_kobo INT NOT NULL,
        currency TEXT NOT NULL DEFAULT 'NGN',
        status TEXT NOT NULL DEFAULT 'pending',
        current_period_start TIMESTAMPTZ,
        current_period_end TIMESTAMPTZ,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS push_tokens (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token TEXT NOT NULL,
        platform TEXT NOT NULL,
        device_id TEXT,
        status TEXT NOT NULL DEFAULT 'active',
        last_registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        last_sent_at TIMESTAMPTZ,
        last_error_at TIMESTAMPTZ,
        last_error_reason TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS notification_deliveries (
        id SERIAL PRIMARY KEY,
        user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        push_token_id INT REFERENCES push_tokens(id) ON DELETE SET NULL,
        event_type TEXT NOT NULL,
        status TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        provider_response JSONB NOT NULL DEFAULT '{}'::jsonb,
        sent_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS phone_number TEXT,
        ADD COLUMN IF NOT EXISTS is_admin BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS premium_status BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS premium_expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS messages_sent_count INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS roles TEXT[] NOT NULL DEFAULT ARRAY['user']::TEXT[],
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
    `);

    await client.query(`
      ALTER TABLE stores
        ADD COLUMN IF NOT EXISTS owner_id INT REFERENCES users(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS address TEXT,
        ADD COLUMN IF NOT EXISTS state TEXT,
        ADD COLUMN IF NOT EXISTS country TEXT,
        ADD COLUMN IF NOT EXISTS delivery_available BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS opening_hours JSONB,
        ADD COLUMN IF NOT EXISTS latitude NUMERIC,
        ADD COLUMN IF NOT EXISTS longitude NUMERIC,
        ADD COLUMN IF NOT EXISTS phone_number TEXT,
        ADD COLUMN IF NOT EXISTS verified BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS is_suspended BOOLEAN NOT NULL DEFAULT false,
        ADD COLUMN IF NOT EXISTS subscription_tier INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS subscription_status TEXT NOT NULL DEFAULT 'inactive',
        ADD COLUMN IF NOT EXISTS subscription_expires_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS image_url TEXT,
        ADD COLUMN IF NOT EXISTS header_images JSONB NOT NULL DEFAULT '[]'::jsonb,
        ADD COLUMN IF NOT EXISTS description TEXT,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE products
        ADD COLUMN IF NOT EXISTS category TEXT,
        ADD COLUMN IF NOT EXISTS description TEXT,
        ADD COLUMN IF NOT EXISTS image_url TEXT,
        ADD COLUMN IF NOT EXISTS tags TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE product_variants
        ADD COLUMN IF NOT EXISTS unit_count INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS stock_quantity INT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS in_stock BOOLEAN NOT NULL DEFAULT true,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE product_images
        ADD COLUMN IF NOT EXISTS public_id TEXT,
        ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP;
    `);

    await client.query(`
      ALTER TABLE saved_stores
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE conversations
        ADD COLUMN IF NOT EXISTS user_last_read_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS owner_last_read_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE messages
        ADD COLUMN IF NOT EXISTS receiver_id INT REFERENCES users(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE payment_transactions
        ADD COLUMN IF NOT EXISTS store_id INT REFERENCES stores(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'pro_subscription',
        ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'NGN',
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'initialized',
        ADD COLUMN IF NOT EXISTS provider_reference TEXT,
        ADD COLUMN IF NOT EXISTS checkout_url TEXT,
        ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS paid_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE subscriptions
        ADD COLUMN IF NOT EXISTS provider_subscription_id TEXT,
        ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'NGN',
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'pending',
        ADD COLUMN IF NOT EXISTS current_period_start TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS current_period_end TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE push_tokens
        ADD COLUMN IF NOT EXISTS device_id TEXT,
        ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active',
        ADD COLUMN IF NOT EXISTS last_registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS last_sent_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_error_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS last_error_reason TEXT,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      ALTER TABLE notification_deliveries
        ADD COLUMN IF NOT EXISTS payload JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS provider_response JSONB NOT NULL DEFAULT '{}'::jsonb,
        ADD COLUMN IF NOT EXISTS sent_at TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);

    await client.query(`
      UPDATE users
      SET roles = ARRAY(
        SELECT role_name
        FROM unnest(
          ARRAY[
            'user'::TEXT,
            CASE WHEN premium_status THEN 'pro'::TEXT ELSE NULL END,
            CASE
              WHEN EXISTS (
                SELECT 1
                FROM stores
                WHERE stores.owner_id = users.id
              )
              THEN 'store_owner'::TEXT
              ELSE NULL
            END
          ]
        ) AS role_name
        WHERE role_name IS NOT NULL
      )
      WHERE roles IS NULL
         OR roles = '{}'::TEXT[]
         OR roles IS DISTINCT FROM ARRAY(
           SELECT role_name
           FROM unnest(
             ARRAY[
               'user'::TEXT,
               CASE WHEN premium_status THEN 'pro'::TEXT ELSE NULL END,
               CASE
                 WHEN EXISTS (
                   SELECT 1
                   FROM stores
                   WHERE stores.owner_id = users.id
                 )
                 THEN 'store_owner'::TEXT
                 ELSE NULL
               END
             ]
           ) AS role_name
           WHERE role_name IS NOT NULL
         );
    `);

    const duplicateUsers = await client.query(`
      SELECT LOWER(email) AS email, COUNT(*)::INT AS count
      FROM users
      GROUP BY LOWER(email)
      HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC
      LIMIT 5;
    `);

    if (duplicateUsers.rows.length > 0) {
      throw new Error(
        `Cannot enforce unique users.email because duplicates exist: ${duplicateUsers.rows
          .map((row) => `${row.email} (${row.count})`)
          .join(", ")}`,
      );
    }

    const duplicateOwnerStores = await client.query(`
      SELECT owner_id, COUNT(*)::INT AS count
      FROM stores
      WHERE owner_id IS NOT NULL
      GROUP BY owner_id
      HAVING COUNT(*) > 1
      ORDER BY COUNT(*) DESC
      LIMIT 5;
    `);

    if (duplicateOwnerStores.rows.length > 0) {
      throw new Error(
        `Cannot enforce one store per owner because multiple stores already exist for owner ids: ${duplicateOwnerStores.rows
          .map((row) => `${row.owner_id} (${row.count})`)
          .join(", ")}`,
      );
    }

    // Give all existing unsuspended stores a 1-month grace period so they
    // remain visible while store owners are notified about the new subscription system.
    await client.query(`
      UPDATE stores
      SET subscription_status      = 'active',
          subscription_expires_at  = NOW() + INTERVAL '1 month'
      WHERE is_suspended = FALSE
        AND subscription_status = 'inactive';
    `);

    await client.query(`
      UPDATE products
      SET updated_at = COALESCE(updated_at, created_at, NOW())
      WHERE updated_at IS NULL;
    `);

    await client.query(`
      UPDATE stores
      SET updated_at = COALESCE(updated_at, created_at, NOW())
      WHERE updated_at IS NULL;
    `);

    await client.query(`
      DELETE FROM saved_stores a
      USING saved_stores b
      WHERE a.id < b.id
        AND a.user_id = b.user_id
        AND a.store_id = b.store_id;
    `);

    await client.query(`
      CREATE EXTENSION IF NOT EXISTS pg_trgm;
    `);

    await client.query(`
      DROP INDEX IF EXISTS users_email_idx;
      CREATE INDEX IF NOT EXISTS stores_owner_id_idx ON stores (owner_id);
      CREATE INDEX IF NOT EXISTS stores_public_store_name_idx
      ON stores (store_name)
      WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND is_suspended = FALSE;
      CREATE INDEX IF NOT EXISTS stores_public_coordinates_idx
      ON stores (latitude, longitude)
      WHERE latitude IS NOT NULL AND longitude IS NOT NULL AND is_suspended = FALSE;
      CREATE INDEX IF NOT EXISTS stores_active_visibility_idx
      ON stores (subscription_status, subscription_expires_at, id)
      WHERE is_suspended = FALSE;
      CREATE UNIQUE INDEX IF NOT EXISTS stores_owner_unique_idx
      ON stores (owner_id)
      WHERE owner_id IS NOT NULL;
      DROP INDEX IF EXISTS products_store_id_idx;
      CREATE INDEX IF NOT EXISTS idx_products_store_id ON products (store_id);
      CREATE INDEX IF NOT EXISTS products_store_id_id_desc_idx
      ON products (store_id, id DESC);
      CREATE INDEX IF NOT EXISTS product_variants_product_id_idx ON product_variants (product_id);
      CREATE INDEX IF NOT EXISTS product_variants_product_stock_sort_idx
      ON product_variants (product_id, in_stock, price, id);
      CREATE INDEX IF NOT EXISTS product_images_product_id_idx ON product_images (product_id);
      CREATE INDEX IF NOT EXISTS product_images_product_id_sort_order_idx ON product_images (product_id, sort_order);
      CREATE INDEX IF NOT EXISTS stores_store_name_trgm_idx
      ON stores USING GIN (store_name gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS stores_category_trgm_idx
      ON stores USING GIN (category gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS products_product_name_trgm_idx
      ON products USING GIN (product_name gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS products_category_trgm_idx
      ON products USING GIN (category gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS product_variants_variant_name_trgm_idx
      ON product_variants USING GIN (variant_name gin_trgm_ops);
      CREATE INDEX IF NOT EXISTS saved_stores_user_id_idx ON saved_stores (user_id);
      CREATE INDEX IF NOT EXISTS saved_stores_store_id_idx ON saved_stores (store_id);
      CREATE UNIQUE INDEX IF NOT EXISTS saved_stores_user_store_unique_idx
      ON saved_stores (user_id, store_id);
      CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_unique_idx
      ON users (LOWER(email));
      CREATE INDEX IF NOT EXISTS conversations_user_id_idx ON conversations (user_id);
      CREATE INDEX IF NOT EXISTS conversations_store_id_idx ON conversations (store_id);
      CREATE INDEX IF NOT EXISTS conversations_store_updated_idx ON conversations (store_id, updated_at DESC);
      CREATE INDEX IF NOT EXISTS conversations_updated_at_idx ON conversations (updated_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS conversations_user_store_unique_idx
      ON conversations (user_id, store_id);
      CREATE INDEX IF NOT EXISTS messages_conversation_id_idx
      ON messages (conversation_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS messages_receiver_created_idx
      ON messages (receiver_id, created_at DESC);
      CREATE INDEX IF NOT EXISTS messages_sender_id_idx ON messages (sender_id);
      CREATE INDEX IF NOT EXISTS messages_receiver_id_idx ON messages (receiver_id);
      CREATE INDEX IF NOT EXISTS users_is_admin_idx ON users (is_admin);
      CREATE INDEX IF NOT EXISTS users_premium_status_idx ON users (premium_status);
      CREATE INDEX IF NOT EXISTS stores_is_suspended_idx ON stores (is_suspended);
      CREATE UNIQUE INDEX IF NOT EXISTS payment_transactions_reference_unique_idx
      ON payment_transactions (reference);
      CREATE INDEX IF NOT EXISTS payment_transactions_user_status_idx
      ON payment_transactions (user_id, status, created_at DESC);
      CREATE INDEX IF NOT EXISTS payment_transactions_store_status_idx
      ON payment_transactions (store_id, status, created_at DESC)
      WHERE store_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS payment_transactions_purpose_status_idx
      ON payment_transactions (purpose, status, created_at DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS subscriptions_user_unique_idx
      ON subscriptions (user_id);
      CREATE INDEX IF NOT EXISTS subscriptions_status_period_idx
      ON subscriptions (status, current_period_end DESC);
      CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_token_unique_idx
      ON push_tokens (token);
      CREATE UNIQUE INDEX IF NOT EXISTS push_tokens_user_device_unique_idx
      ON push_tokens (user_id, device_id)
      WHERE device_id IS NOT NULL;
      CREATE INDEX IF NOT EXISTS push_tokens_user_status_idx
      ON push_tokens (user_id, status, last_registered_at DESC);
      CREATE INDEX IF NOT EXISTS notification_deliveries_user_event_sent_idx
      ON notification_deliveries (user_id, event_type, sent_at DESC);
      CREATE INDEX IF NOT EXISTS notification_deliveries_status_created_idx
      ON notification_deliveries (status, created_at DESC);
    `);

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = ensureSchema;
