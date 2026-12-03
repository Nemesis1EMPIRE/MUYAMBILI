const {
    authRequest,
    method,
    rateLimit,
    requireSameOrigin,
    respond,
    setSessionCookie,
    validEmail
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const { email, password } = req.body || {};
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (!validEmail(normalizedEmail) || typeof password !== "string" || password.length > 128) {
            return respond(res, 400, { error: "Adresse e-mail ou mot de passe invalide." });
        }
        if (!await rateLimit(req, res, "login", normalizedEmail, 5, 900)) return;
        if (!await rateLimit(req, res, "login-ip", "all", 30, 900)) return;

        const { response, result } = await authRequest("token?grant_type=password", {
            email: normalizedEmail,
            password
        });
        if (!response.ok || !result.access_token || !result.user?.email_confirmed_at) {
            return respond(res, 401, { error: "Identifiants incorrects ou adresse e-mail non vérifiée." });
        }
        setSessionCookie(res, result);
        respond(res, 200, {
            user: {
                id: result.user.id,
                email: result.user.email,
                username: result.user.user_metadata?.username || ""
            }
        });
    } catch (error) {
        console.error("Erreur de connexion:", error.message);
        respond(res, 503, { error: "Le service de connexion est temporairement indisponible." });
    }
};
