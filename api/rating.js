const {
    authenticatedUser,
    method,
    numericValue,
    requireSameOrigin,
    respond,
    serviceRequest
} = require("../lib/backend");
const { getPublishedWork, isValidItemId } = require("../lib/catalog");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET", "POST"])) return;
    if (req.method === "POST" && !requireSameOrigin(req, res)) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise." });

        if (req.method === "GET") {
            const ratings = await serviceRequest(
                `/rest/v1/ratings?select=item_id,rating&user_id=eq.${encodeURIComponent(session.user.id)}`
            );
            return respond(res, 200, { ratings });
        }

        const { itemId } = req.body || {};
        const rating = Number(req.body?.rating);
        if (!isValidItemId(itemId) || !Number.isInteger(rating) || rating < 1 || rating > 5) {
            return respond(res, 400, { error: "Note invalide." });
        }
        if (!await getPublishedWork(itemId)) return respond(res, 404, { error: "Œuvre introuvable." });
        await serviceRequest("/rest/v1/ratings", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify({
                user_id: session.user.id,
                item_id: itemId,
                rating,
                updated_at: new Date().toISOString()
            })
        });
        respond(res, 200, { itemId, rating });
    } catch (error) {
        console.error("Erreur d'enregistrement de la note:", error.message);
        respond(res, 503, { error: "Impossible d'enregistrer cette note." });
    }
};
