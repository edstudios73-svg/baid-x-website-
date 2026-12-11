// /api/auth/phone/start | verify | login | password   ->   handlers in api/_lib/phoneauth/
const { dispatch } = require("../../_lib/phoneauth/cors");
module.exports = dispatch({ start: require("../../_lib/phoneauth/start"), verify: require("../../_lib/phoneauth/verify"), login: require("../../_lib/phoneauth/login"), password: require("../../_lib/phoneauth/password") });
