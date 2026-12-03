const {
    authRequest,
    method,
    requireSameOrigin,
    respond,
    validPassword
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const { accessToken, password } = req.body || {};
        if (typeof accessToken !== "string" || accessToken.length > 4096 || !validPassword(password)) {
            return respond(res, 400, { error: "Lien de récupération invalide ou mot de passe trop court (12 caractères minimum)." });
        }
        const { response } = await authRequest("user", { password }, accessToken, "PUT");
        if (!response.ok) return respond(res, 400, { error: "Le lien de récupération a expiré ou n'est pas valide." });
        respond(res, 200, { message: "Mot de passe mis à jour. Vous pouvez vous connecter." });
    } catch (error) {
        console.error("Erreur de changement de mot de passe:", error.message);
        respond(res, 503, { error: "Impossible de modifier le mot de passe." });
    }
};
