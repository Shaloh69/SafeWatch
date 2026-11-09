// Seed scripts write known, published dev credentials and fixture rows. They must never run against
// the production DB (P2). Production and dev share a host (127.0.0.1 on the server PC), so the old
// "DB_HOST must be local" check cannot tell them apart. The production .env sets
// SAFEWATCH_ENV=production, and only production uses the sw_prod DB user.
module.exports = function refuseProduction(script) {
  if (process.env.SAFEWATCH_ENV === 'production' || process.env.DB_USER === 'sw_prod') {
    console.error(`Refusing to run ${script}: this .env is PRODUCTION (SAFEWATCH_ENV/DB_USER). P2.`);
    process.exit(1);
  }
};
