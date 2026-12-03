const {
    authRequest,
    method,
    rateLimit,
    requireSameOrigin,
    respond,
    validEmail
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!validEmail(email)) return respond(res, 400, { error: "Adresse e-mail invalide." });
        if (!await rateLimit(req, res, "recover", email, 3, 3600)) return;
        if (!await rateLimit(req, res, "recover-ip", "all", 10, 3600)) return;

        const siteUrl = process.env.SITE_URL;
        if (!siteUrl) throw new Error("La variable SITE_URL n'est pas configurée.");
        const redirect = encodeURIComponent(`${siteUrl.replace(/\/$/, "")}/?reset=1`);
        const { response } = await authRequest(`recover?redirect_to=${redirect}`, { email });
        if (!response.ok) return respond(res, 502, { error: "Impossible d'envoyer le courriel de récupération." });
        respond(res, 200, { message: "Si ce compte existe, un lien de récupération a été envoyé." });
    } catch (error) {
        console.error("Erreur de récupération:", error.message);
        respond(res, 503, { error: "Le service de récupération est temporairement indisponible." });
    }
};
