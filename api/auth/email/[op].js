// /api/auth/email/start | verify   ->   handlers in api/_lib/emailauth/ (setting the password afterwards uses /api/auth/phone/password)
const { dispatch } = require("../../_lib/phoneauth/cors");
module.exports = dispatch({ start: require("../../_lib/emailauth/start"), verify: require("../../_lib/emailauth/verify") });
