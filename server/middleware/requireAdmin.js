// Never trust a role supplied by the client or a JWT claim.
function createRequireAdmin(hasGrant) {
  return async function requireAdmin(req, res, next) {
    res.set('Cache-Control', 'no-store');
    if (!req.user?._id) return res.status(401).json({ success: false, message: 'Authentication required' });
    if (req.user.isBlocked !== false || req.user.isPhoneVerified !== true) return res.status(403).json({ success: false, message: 'Admin access denied' });
    try {
      if (!await hasGrant(req.user._id)) return res.status(403).json({ success: false, message: 'Admin access denied' });
    } catch {
      return res.status(503).json({ success: false, message: 'Admin permission service unavailable' });
    }
    return next();
  };
}
module.exports = { createRequireAdmin };
