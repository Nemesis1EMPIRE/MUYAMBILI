const {
    authenticatedUser,
    method,
    numericValue,
    requireSameOrigin,
    respond,
    serviceRequest
} = require("../lib/backend");
const { getPublishedChapter, isValidItemId } = require("../lib/catalog");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET", "POST"])) return;
    if (req.method === "POST" && !requireSameOrigin(req, res)) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise." });
        if (req.method === "GET") {
            const history = await serviceRequest(
                `/rest/v1/reading_progress?select=item_id,chapter_index,page_number,updated_at&user_id=eq.${encodeURIComponent(session.user.id)}&order=updated_at.desc`
            );
            return respond(res, 200, { history });
        }

        const { itemId } = req.body || {};
        const chapterIndex = numericValue(req.body?.chapterIndex);
        const pageNumber = numericValue(req.body?.pageNumber);
        if (!isValidItemId(itemId) || chapterIndex === null ||
            pageNumber === null || pageNumber < 1 || pageNumber > 10000) {
            return respond(res, 400, { error: "Progression de lecture invalide." });
        }
        if (!await getPublishedChapter(itemId, chapterIndex)) {
            return respond(res, 404, { error: "Chapitre introuvable." });
        }

        const userId = session.user.id;
        const row = {
            user_id: userId,
            item_id: itemId,
            chapter_index: chapterIndex,
            page_number: pageNumber,
            updated_at: new Date().toISOString()
        };
        await serviceRequest("/rest/v1/reading_progress", {
            method: "POST",
            headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
            body: JSON.stringify(row)
        });
        await serviceRequest("/rest/v1/chapter_views", {
            method: "POST",
            headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
            body: JSON.stringify({ user_id: userId, item_id: itemId, chapter_index: chapterIndex })
        });
        respond(res, 200, { itemId, chapterIndex, pageNumber });
    } catch (error) {
        console.error("Erreur d'enregistrement de la progression:", error.message);
        respond(res, 503, { error: "Impossible d'enregistrer la progression." });
    }
};
