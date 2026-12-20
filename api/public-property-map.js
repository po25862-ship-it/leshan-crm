const { createPublicPropertyMapHandler } = require("./_lib/public-property-map");

// Reuse the CRM deployment's existing Firebase Admin setup. Only initialize it
// after the server-to-server feed token has been checked.
const feed = createPublicPropertyMapHandler(() => {
  const { ensureFirebaseAdmin } = require("./_lib/market-auth");
  return ensureFirebaseAdmin();
});

module.exports = (req, res) => {
  if (!['preview', 'tour', 'community'].includes(req.query?.view)) return feed(req, res);
  const { ensureFirebaseAdmin, requireFirebaseUser } = require('./_lib/market-auth');
  const { createAtlasHandler } = require('./_lib/atlas-tour');
  return createAtlasHandler({ getAdmin: ensureFirebaseAdmin, authenticate: requireFirebaseUser })(req, res);
};
