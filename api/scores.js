import crypto from "node:crypto";
import { attachDatabasePool } from "@vercel/functions";
import pg from "pg";

const { Pool } = pg;

const MAX_BATCH_HITS = 100;
const NO_STORE_HEADERS = {
  "Cache-Control": "no-store, no-cache, must-revalidate",
  "Content-Type": "application/json; charset=utf-8",
};
// Short CDN cache (1s) lets hundreds of live viewers share ~1 DB read/sec per region
const LIVE_GET_HEADERS = {
  "Cache-Control": "public, max-age=0, s-maxage=1, stale-while-revalidate=1",
  "Content-Type": "application/json; charset=utf-8",
};

// Module-scope pool reused across concurrent requests on Fluid Compute
const connectionString = process.env.DATABASE_URL_POOLED ?? process.env.DATABASE_URL;
const pool = connectionString ? new Pool({ connectionString, max: 5 }) : null;
if (pool) {
  attachDatabasePool(pool);
}

let schemaReadyPromise = null;

function ensureSchema() {
  if (!pool) {
    throw new Error("Database connection string is not configured");
  }
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      await pool.query(`
        CREATE TABLE IF NOT EXISTS fight_scores (
          id SMALLINT PRIMARY KEY CHECK (id = 1),
          left_hits BIGINT NOT NULL DEFAULT 0,
          right_hits BIGINT NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await pool.query(`
        INSERT INTO fight_scores (id, left_hits, right_hits)
        VALUES (1, 0, 0)
        ON CONFLICT (id) DO NOTHING;
      `);
    })().catch((err) => {
      schemaReadyPromise = null;
      throw err;
    });
  }
  return schemaReadyPromise;
}

function json(payload, status = 200, headers = NO_STORE_HEADERS) {
  return new Response(JSON.stringify(payload), {
    status,
    headers,
  });
}

function parseHitDelta(val) {
  const num = Number(val);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(MAX_BATCH_HITS, Math.floor(num));
}

function safePinMatches(entered, expected) {
  const a = Buffer.from(String(entered ?? ""), "utf8");
  const b = Buffer.from(String(expected ?? ""), "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET() {
  try {
    await ensureSchema();
    const { rows } = await pool.query(
      "SELECT left_hits, right_hits FROM fight_scores WHERE id = 1;"
    );
    const row = rows[0] ?? { left_hits: 0, right_hits: 0 };
    return json(
      {
        left: Number(row.left_hits),
        right: Number(row.right_hits),
      },
      200,
      LIVE_GET_HEADERS
    );
  } catch (err) {
    console.error("GET /api/scores failed:", err);
    return json({ error: "Could not load global scores" }, 500);
  }
}

export async function POST(request) {
  let body;
  try {
    const raw = await request.text();
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const action = body?.action === "reset" ? "reset" : "hit";

  try {
    await ensureSchema();

    if (action === "reset") {
      const expectedPin = process.env.OWNER_PIN || "1234";
      if (!safePinMatches(body?.pin, expectedPin)) {
        return json({ error: "Incorrect owner PIN" }, 403);
      }
      const { rows } = await pool.query(`
        UPDATE fight_scores
        SET left_hits = 0,
            right_hits = 0,
            updated_at = NOW()
        WHERE id = 1
        RETURNING left_hits, right_hits;
      `);
      const row = rows[0] ?? { left_hits: 0, right_hits: 0 };
      return json({
        left: Number(row.left_hits),
        right: Number(row.right_hits),
      });
    }

    const addLeft = parseHitDelta(body?.left);
    const addRight = parseHitDelta(body?.right);

    if (addLeft === 0 && addRight === 0) {
      const { rows } = await pool.query(
        "SELECT left_hits, right_hits FROM fight_scores WHERE id = 1;"
      );
      const row = rows[0] ?? { left_hits: 0, right_hits: 0 };
      return json({
        left: Number(row.left_hits),
        right: Number(row.right_hits),
      });
    }

    const { rows } = await pool.query(
      `
        UPDATE fight_scores
        SET left_hits = left_hits + $1,
            right_hits = right_hits + $2,
            updated_at = NOW()
        WHERE id = 1
        RETURNING left_hits, right_hits;
      `,
      [addLeft, addRight]
    );
    const row = rows[0] ?? { left_hits: 0, right_hits: 0 };
    return json(
      {
        left: Number(row.left_hits),
        right: Number(row.right_hits),
      },
      200,
      LIVE_GET_HEADERS
    );
  } catch (err) {
    console.error("POST /api/scores failed:", err);
    return json({ error: "Could not save global scores" }, 500);
  }
}
