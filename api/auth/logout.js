const {
    authRequest,
    clearSessionCookie,
    method,
    readCookie,
    requireSameOrigin,
    respond
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const session = readCookie(req);
        if (session) {
            const { response } = await authRequest("logout", {}, session.access_token);
            if (!response.ok) throw new Error("Le fournisseur n'a pas révoqué la session.");
        }
        clearSessionCookie(res);
        respond(res, 200, { message: "Déconnexion réussie." });
    } catch (error) {
        console.error("Erreur de déconnexion:", error.message);
        clearSessionCookie(res);
        respond(res, 503, { error: "La session locale est fermée, mais la révocation distante a échoué." });
    }
};
