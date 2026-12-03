const {
    authenticatedUser,
    method,
    requireSameOrigin,
    respond,
    serviceRequest
} = require("../lib/backend");
const { getPublishedWork, isValidItemId } = require("../lib/catalog");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET", "PUT"])) return;
    if (req.method === "PUT" && !requireSameOrigin(req, res)) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise." });

        if (req.method === "GET") {
            const favorites = await serviceRequest(
                `/rest/v1/favorites?select=item_id&user_id=eq.${encodeURIComponent(session.user.id)}`
            );
            return respond(res, 200, { favorites: favorites.map(row => row.item_id) });
        }

        const { itemId, favorite } = req.body || {};
        if (!isValidItemId(itemId) || typeof favorite !== "boolean") {
            return respond(res, 400, { error: "Favori invalide." });
        }
        if (favorite) {
            if (!await getPublishedWork(itemId)) return respond(res, 404, { error: "Œuvre introuvable." });
            await serviceRequest("/rest/v1/favorites", {
                method: "POST",
                headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
                body: JSON.stringify({ user_id: session.user.id, item_id: itemId })
            });
        } else {
            await serviceRequest(
                `/rest/v1/favorites?user_id=eq.${encodeURIComponent(session.user.id)}&item_id=eq.${encodeURIComponent(itemId)}`,
                { method: "DELETE", headers: { Prefer: "return=minimal" } }
            );
        }
        respond(res, 200, { itemId, favorite });
    } catch (error) {
        console.error("Erreur de gestion des favoris:", error.message);
        respond(res, 503, { error: "Impossible de mettre à jour les favoris." });
    }
};
