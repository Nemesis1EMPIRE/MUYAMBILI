const { config, method, numericValue, respond } = require("../lib/backend");
const { getPublishedChapter, getPublishedWork, isValidItemId } = require("../lib/catalog");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET"])) return;
    const itemId = req.query?.itemId;
    if (!isValidItemId(itemId)) return respond(res, 400, { error: "Œuvre invalide." });
    const rawChapter = req.query?.chapterIndex;
    const chapterIndex = rawChapter === undefined ? null : numericValue(rawChapter);
    if (rawChapter !== undefined && chapterIndex === null) {
        return respond(res, 400, { error: "Chapitre invalide." });
    }
    try {
        if (!await getPublishedWork(itemId)) return respond(res, 404, { error: "Œuvre introuvable." });
        if (chapterIndex !== null && !await getPublishedChapter(itemId, chapterIndex)) {
            return respond(res, 400, { error: "Chapitre invalide." });
        }
        const { url, serviceKey } = config();
        const chapterFilter = chapterIndex === null ? "" : `&chapter_index=eq.${chapterIndex}`;
        const response = await fetch(
            `${url}/rest/v1/chapter_views?select=item_id&item_id=eq.${encodeURIComponent(itemId)}${chapterFilter}`,
            {
                headers: {
                    apikey: serviceKey,
                    Authorization: `Bearer ${serviceKey}`,
                    Prefer: "count=exact",
                    Range: "0-0"
                }
            }
        );
        if (!response.ok) throw new Error("Impossible de compter les vues.");
        const contentRange = response.headers.get("content-range") || "*/0";
        const count = Number(contentRange.split("/").pop());
        respond(res, 200, {
            itemId,
            ...(chapterIndex === null ? {} : { chapterIndex }),
            views: Number.isSafeInteger(count) ? count : 0
        });
    } catch (error) {
        console.error("Erreur de lecture des statistiques:", error.message);
        respond(res, 503, { error: "Impossible de charger le nombre de lectures." });
    }
};
