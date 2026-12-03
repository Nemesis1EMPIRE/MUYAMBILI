const { authenticatedUser, method, respond, serviceRequest } = require("../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET"])) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise." });
        const userId = encodeURIComponent(session.user.id);
        const [favorites, ratings, history] = await Promise.all([
            serviceRequest(`/rest/v1/favorites?select=item_id&user_id=eq.${userId}`),
            serviceRequest(`/rest/v1/ratings?select=item_id,rating&user_id=eq.${userId}`),
            serviceRequest(`/rest/v1/reading_progress?select=item_id,chapter_index,page_number,updated_at&user_id=eq.${userId}&order=updated_at.desc`)
        ]);
        respond(res, 200, { favorites, ratings, history });
    } catch (error) {
        console.error("Erreur de chargement de la bibliothèque:", error.message);
        respond(res, 503, { error: "Impossible de charger votre bibliothèque." });
    }
};
