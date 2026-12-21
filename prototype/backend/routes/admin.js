const express = require("express");
const pool = require("../config/db");
const authMiddleware = require("../middleware/authMiddleware");
const adminOnlyMiddleware = require("../middleware/adminOnlyMiddleware");

const { requireNumericIds } = require("../utils/routeIds");
const { invalidatePublicReadCaches } = require("../utils/publicRouteCaches");

const router = express.Router();
requireNumericIds(router, "storeId", "productId", "reportId");

router.use(authMiddleware, adminOnlyMiddleware);

function parseInteger(value) {
  const parsed = Number.parseInt(String(value || ""), 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function parseBooleanFlag(value) {
  return typeof value === "boolean" ? value : null;
}

function normalizeNumeric(value) {
  if (typeof value === "string" && value.trim() !== "") {
    const numeric = Number(value);
    return Number.isFinite(numeric) ? numeric : value;
  }

  return value;
}

router.get("/stats", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        (SELECT COUNT(*)::INT FROM users) AS total_users,
        (SELECT COUNT(*)::INT FROM users WHERE is_admin = TRUE) AS total_admins,
        (SELECT COUNT(*)::INT FROM users WHERE premium_status = TRUE) AS total_pro_users,
        (
          SELECT COUNT(*)::INT
          FROM users u
          WHERE COALESCE(u.roles, ARRAY[]::TEXT[]) @> ARRAY['store_owner']::TEXT[]
             OR EXISTS (
               SELECT 1
               FROM stores s
               WHERE s.owner_id = u.id
             )
        ) AS total_store_owners,
        (SELECT COUNT(*)::INT FROM stores) AS total_stores,
        (SELECT COUNT(*)::INT FROM products) AS total_products,
        (SELECT COUNT(*)::INT FROM conversations) AS total_chats
    `);

    res.json({
      stats: rows[0] || {
        total_admins: 0,
        total_users: 0,
        total_pro_users: 0,
        total_store_owners: 0,
        total_stores: 0,
        total_products: 0,
        total_chats: 0,
      },
    });
  } catch (error) {
    console.error("admin stats failed", error);
    res.status(500).json({
      message: "Could not load dashboard stats",
    });
  }
});

router.get("/users", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        u.id,
        u.name,
        u.email,
        u.is_admin,
        u.premium_status,
        u.roles,
        u.phone_number,
        u.created_at,
        EXISTS (
          SELECT 1
          FROM stores s
          WHERE s.owner_id = u.id
        ) AS has_owned_store,
        (
          SELECT COUNT(*)::INT
          FROM stores s
          WHERE s.owner_id = u.id
        ) AS store_count,
        CASE
          WHEN u.is_admin THEN 'admin'
          WHEN COALESCE(u.roles, ARRAY[]::TEXT[]) @> ARRAY['store_owner']::TEXT[]
            OR EXISTS (
              SELECT 1
              FROM stores s
              WHERE s.owner_id = u.id
            ) THEN 'store_owner'
          ELSE 'user'
        END AS role
      FROM users u
      ORDER BY u.created_at DESC, u.id DESC
    `);

    res.json({
      users: rows.map((user) => ({
        id: Number(user.id),
        name: user.name,
        email: user.email,
        role: user.role,
        is_admin: Boolean(user.is_admin),
        premium_status: Boolean(user.premium_status),
        is_store_owner:
          Boolean(user.has_owned_store) ||
          (Array.isArray(user.roles) && user.roles.includes("store_owner")),
        has_owned_store: Boolean(user.has_owned_store),
        store_count: Number(user.store_count || 0),
        phone_number: user.phone_number ?? null,
        roles: Array.isArray(user.roles) ? user.roles : [],
        created_at: user.created_at,
      })),
    });
  } catch (error) {
    console.error("admin users failed", error);
    res.status(500).json({
      message: "Could not load users",
    });
  }
});

router.get("/stores", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        s.id,
        s.owner_id,
        s.store_name,
        s.category,
        s.address,
        s.state,
        s.country,
        s.phone_number,
        s.delivery_available,
        s.is_suspended,
        s.created_at,
        u.name AS owner_name,
        u.email AS owner_email,
        COUNT(p.id)::INT AS product_count
      FROM stores s
      LEFT JOIN users u ON u.id = s.owner_id
      LEFT JOIN products p ON p.store_id = s.id
      GROUP BY s.id, u.id
      ORDER BY s.created_at DESC, s.id DESC
    `);

    res.json({
      stores: rows.map((store) => ({
        id: Number(store.id),
        owner_id: store.owner_id === null ? null : Number(store.owner_id),
        store_name: store.store_name,
        owner_name: store.owner_name ?? null,
        owner_email: store.owner_email ?? null,
        category: store.category ?? null,
        address: store.address ?? null,
        state: store.state ?? null,
        country: store.country ?? null,
        phone_number: store.phone_number ?? null,
        delivery_available: Boolean(store.delivery_available),
        is_suspended: Boolean(store.is_suspended),
        product_count: Number(store.product_count || 0),
        created_at: store.created_at,
      })),
    });
  } catch (error) {
    console.error("admin stores failed", error);
    res.status(500).json({
      message: "Could not load stores",
    });
  }
});

router.get("/stores/:storeId", async (req, res) => {
  const storeId = parseInteger(req.params.storeId);

  if (!storeId) {
    return res.status(400).json({
      message: "Invalid store id",
    });
  }

  try {
    const storeResult = await pool.query(
      `
        SELECT
          s.id,
          s.owner_id,
          s.store_name,
          s.category,
          s.address,
          s.state,
          s.country,
          s.phone_number,
          s.delivery_available,
          s.description,
          s.image_url,
          s.header_images,
          s.is_suspended,
          s.created_at,
          u.name AS owner_name,
          u.email AS owner_email,
          COUNT(p.id)::INT AS product_count
        FROM stores s
        LEFT JOIN users u ON u.id = s.owner_id
        LEFT JOIN products p ON p.store_id = s.id
        WHERE s.id = $1
        GROUP BY s.id, u.id
        LIMIT 1
      `,
      [storeId],
    );

    if (storeResult.rows.length === 0) {
      return res.status(404).json({
        message: "Store not found",
      });
    }

    const productsResult = await pool.query(
      `
        SELECT
          p.id,
          p.store_id,
          p.product_name,
          p.category,
          p.description,
          p.image_url,
          p.tags,
          p.created_at,
          COALESCE(
            json_agg(
              json_build_object(
                'id', pv.id,
                'variant_name', pv.variant_name,
                'price', pv.price,
                'unit_count', COALESCE(pv.unit_count, 1),
                'stock_quantity', pv.stock_quantity,
                'in_stock', pv.in_stock
              )
              ORDER BY pv.id
            ) FILTER (WHERE pv.id IS NOT NULL),
            '[]'::json
          ) AS variants
        FROM products p
        LEFT JOIN product_variants pv ON pv.product_id = p.id
        WHERE p.store_id = $1
        GROUP BY p.id
        ORDER BY p.created_at DESC, p.id DESC
      `,
      [storeId],
    );

    const store = storeResult.rows[0];

    res.json({
      store: {
        id: Number(store.id),
        owner_id: store.owner_id === null ? null : Number(store.owner_id),
        owner_name: store.owner_name ?? null,
        owner_email: store.owner_email ?? null,
        store_name: store.store_name,
        category: store.category ?? null,
        address: store.address ?? null,
        state: store.state ?? null,
        country: store.country ?? null,
        phone_number: store.phone_number ?? null,
        delivery_available: Boolean(store.delivery_available),
        description: store.description ?? null,
        image_url: store.image_url ?? null,
        header_images: Array.isArray(store.header_images)
          ? store.header_images
          : [],
        is_suspended: Boolean(store.is_suspended),
        product_count: Number(store.product_count || 0),
        created_at: store.created_at,
      },
      products: productsResult.rows.map((product) => ({
        id: Number(product.id),
        store_id: Number(product.store_id),
        product_name: product.product_name,
        category: product.category ?? null,
        description: product.description ?? null,
        image_url: product.image_url ?? null,
        tags: Array.isArray(product.tags) ? product.tags : [],
        created_at: product.created_at,
        variants: Array.isArray(product.variants)
          ? product.variants.map((variant) => ({
              id: Number(variant.id),
              variant_name: variant.variant_name ?? null,
              price: normalizeNumeric(variant.price),
              unit_count: normalizeNumeric(variant.unit_count) ?? 1,
              stock_quantity: normalizeNumeric(variant.stock_quantity),
              in_stock: Boolean(variant.in_stock),
            }))
          : [],
      })),
    });
  } catch (error) {
    console.error("admin store detail failed", error);
    res.status(500).json({
      message: "Could not load store detail",
    });
  }
});

router.patch("/stores/:storeId/status", async (req, res) => {
  const storeId = parseInteger(req.params.storeId);
  const isSuspended = parseBooleanFlag(req.body?.is_suspended);

  if (!storeId) {
    return res.status(400).json({
      message: "Invalid store id",
    });
  }

  if (isSuspended === null) {
    return res.status(400).json({
      message: "is_suspended must be true or false",
    });
  }

  try {
    const { rows } = await pool.query(
      `
        UPDATE stores
        SET is_suspended = $1
        WHERE id = $2
        RETURNING id, store_name, is_suspended
      `,
      [isSuspended, storeId],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Store not found",
      });
    }

    invalidatePublicReadCaches();

    res.json({
      message: isSuspended ? "Store suspended" : "Store restored",
      store: {
        id: Number(rows[0].id),
        store_name: rows[0].store_name,
        is_suspended: Boolean(rows[0].is_suspended),
      },
    });
  } catch (error) {
    console.error("admin store status failed", error);
    res.status(500).json({
      message: "Could not update store status",
    });
  }
});

router.delete("/stores/:storeId", async (req, res) => {
  const storeId = parseInteger(req.params.storeId);

  if (!storeId) {
    return res.status(400).json({
      message: "Invalid store id",
    });
  }

  try {
    const { rows } = await pool.query(
      `
        DELETE FROM stores
        WHERE id = $1
        RETURNING id, store_name
      `,
      [storeId],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Store not found",
      });
    }

    invalidatePublicReadCaches();

    res.json({
      message: "Store deleted successfully",
      store: {
        id: Number(rows[0].id),
        store_name: rows[0].store_name,
      },
    });
  } catch (error) {
    console.error("admin delete store failed", error);
    res.status(500).json({
      message: "Could not delete store",
    });
  }
});

router.get("/products", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        p.id,
        p.store_id,
        p.product_name,
        p.created_at,
        s.store_name,
        COALESCE(
          json_agg(
            json_build_object(
              'id', pv.id,
              'variant_name', pv.variant_name,
              'price', pv.price,
              'unit_count', COALESCE(pv.unit_count, 1),
              'stock_quantity', pv.stock_quantity,
              'in_stock', pv.in_stock
            )
            ORDER BY pv.id
          ) FILTER (WHERE pv.id IS NOT NULL),
          '[]'::json
        ) AS variants
      FROM products p
      JOIN stores s ON s.id = p.store_id
      LEFT JOIN product_variants pv ON pv.product_id = p.id
      GROUP BY p.id, s.store_name
      ORDER BY p.created_at DESC, p.id DESC
    `);

    res.json({
      products: rows.map((product) => ({
        id: Number(product.id),
        store_id: Number(product.store_id),
        product_name: product.product_name,
        store_name: product.store_name,
        created_at: product.created_at,
        variants: Array.isArray(product.variants)
          ? product.variants.map((variant) => ({
              id: Number(variant.id),
              variant_name: variant.variant_name ?? null,
              price: normalizeNumeric(variant.price),
              unit_count: normalizeNumeric(variant.unit_count) ?? 1,
              stock_quantity: normalizeNumeric(variant.stock_quantity),
              in_stock: Boolean(variant.in_stock),
            }))
          : [],
      })),
    });
  } catch (error) {
    console.error("admin products failed", error);
    res.status(500).json({
      message: "Could not load products",
    });
  }
});

router.delete("/products/:productId", async (req, res) => {
  const productId = parseInteger(req.params.productId);

  if (!productId) {
    return res.status(400).json({
      message: "Invalid product id",
    });
  }

  try {
    const { rows } = await pool.query(
      `
        DELETE FROM products
        WHERE id = $1
        RETURNING id, product_name
      `,
      [productId],
    );

    if (rows.length === 0) {
      return res.status(404).json({
        message: "Product not found",
      });
    }

    invalidatePublicReadCaches();

    res.json({
      message: "Product deleted successfully",
      product: {
        id: Number(rows[0].id),
        product_name: rows[0].product_name,
      },
    });
  } catch (error) {
    console.error("admin delete product failed", error);
    res.status(500).json({
      message: "Could not delete product",
    });
  }
});

router.get("/reports", async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        r.id, r.reason, r.details, r.messages, r.status, r.created_at,
        r.store_id, s.store_name, s.is_suspended, s.owner_id,
        r.reported_user_id, reported.name AS reported_name,
        reported.email AS reported_email,
        reporter.name AS reporter_name, reporter.email AS reporter_email
      FROM chat_reports r
      JOIN users reported ON reported.id = r.reported_user_id
      LEFT JOIN users reporter ON reporter.id = r.reporter_id
      LEFT JOIN stores s ON s.id = r.store_id
      ORDER BY (r.status = 'open') DESC, r.created_at DESC, r.id DESC
      LIMIT 200
    `);

    res.json({
      reports: rows.map((row) => ({
        created_at: row.created_at,
        details: row.details,
        id: Number(row.id),
        is_store: Number(row.owner_id) === Number(row.reported_user_id),
        is_suspended: Boolean(row.is_suspended),
        messages: row.messages,
        reason: row.reason,
        reported_email: row.reported_email,
        reported_name: row.reported_name,
        reporter_email: row.reporter_email,
        reporter_name: row.reporter_name,
        status: row.status,
        store_id: row.store_id === null ? null : Number(row.store_id),
        store_name: row.store_name,
      })),
    });
  } catch (error) {
    console.error("admin reports failed", error);
    res.status(500).json({ message: "Could not load reports" });
  }
});

router.patch("/reports/:reportId", async (req, res) => {
  const status = req.body?.status;

  if (status !== "open" && status !== "resolved") {
    return res.status(400).json({ message: "status must be open or resolved" });
  }

  try {
    const { rowCount } = await pool.query(
      `UPDATE chat_reports SET status = $1 WHERE id = $2`,
      [status, Number(req.params.reportId)],
    );

    if (rowCount === 0) {
      return res.status(404).json({ message: "Report not found" });
    }

    return res.json({ message: "Report updated", status });
  } catch (error) {
    if (error?.code === "23505") {
      return res
        .status(409)
        .json({
          message: "There is already a newer open report for this chat",
        });
    }

    console.error("admin report update failed", error);
    return res.status(500).json({ message: "Could not update this report" });
  }
});

module.exports = router;
