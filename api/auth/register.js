const {
    authRequest,
    method,
    rateLimit,
    requireSameOrigin,
    respond,
    validEmail,
    validPassword,
    validUserName
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const { username, email, password } = req.body || {};
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (!validUserName(username) || !validEmail(normalizedEmail) || !validPassword(password)) {
            return respond(res, 400, { error: "Vérifiez le pseudonyme, l'adresse e-mail et le mot de passe (12 caractères minimum)." });
        }
        if (!await rateLimit(req, res, "register", normalizedEmail, 5, 3600)) return;
        if (!await rateLimit(req, res, "register-ip", "all", 20, 3600)) return;

        const { response, result } = await authRequest("signup", {
            email: normalizedEmail,
            password,
            data: { username: username.trim() }
        });
        if (!response.ok) {
            return respond(res, response.status === 429 ? 429 : 400, {
                error: result.msg || result.message || "Impossible de créer le compte."
            });
        }
        respond(res, 201, {
            message: "Compte créé. Consultez votre e-mail pour confirmer l'inscription."
        });
    } catch (error) {
        console.error("Erreur d'inscription:", error.message);
        respond(res, 503, { error: "Le service d'inscription est temporairement indisponible." });
    }
};
