// Seed scripts create accounts with a well-known password (and reset it on
// accounts that already exist), so they must never touch the live database.
function assertLocalDatabase() {
  let host = "";

  try {
    host = new URL(String(process.env.DATABASE_URL || "")).hostname;
  } catch {
    host = "";
  }

  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
    console.error(
      "Refusing to seed: DATABASE_URL is not a local database. Seeding is for local testing only.",
    );
    process.exit(1);
  }
}

module.exports = assertLocalDatabase;
