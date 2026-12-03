const {
    authenticatedUser,
    clearSessionCookie,
    method,
    requireSameOrigin,
    respond,
    serviceRequest
} = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["DELETE"]) || !requireSameOrigin(req, res)) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise." });
        await serviceRequest(`/auth/v1/admin/users/${encodeURIComponent(session.user.id)}`, {
            method: "DELETE"
        });
        clearSessionCookie(res);
        respond(res, 200, { message: "Compte supprimé." });
    } catch (error) {
        console.error("Erreur de suppression du compte:", error.message);
        respond(res, 503, { error: "Impossible de supprimer le compte." });
    }
};
