const { seedLocalFixture } = require("./local-stack.cjs");

module.exports = async function globalSetup() {
  const key = process.env.E2E_SUPABASE_PUBLISHABLE_KEY ?? "";
  if (!key.startsWith("sb_publishable_")) {
    throw new Error("E2E requires the local publishable key");
  }
  await seedLocalFixture(key);
};
