const { authenticatedUser, method, respond } = require("../../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET"])) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 200, { user: null });
        respond(res, 200, {
            user: {
                id: session.user.id,
                email: session.user.email,
                username: session.user.user_metadata?.username || ""
            }
        });
    } catch (error) {
        console.error("Erreur de vérification de session:", error.message);
        respond(res, 503, { error: "Impossible de vérifier la session." });
    }
};
