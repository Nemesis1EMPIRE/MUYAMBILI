const { authenticatedUser, config, method, numericValue, respond, serviceRequest } = require("../lib/backend");
const { getPublishedChapter } = require("../lib/catalog");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET"])) return;
    try {
        const session = await authenticatedUser(req, res);
        if (!session) return respond(res, 401, { error: "Connexion requise pour lire." });

        const itemId = req.query?.itemId;
        const chapterIndex = numericValue(req.query?.chapter);
        const chapter = chapterIndex === null ? null : await getPublishedChapter(itemId, chapterIndex);
        if (!chapter) return respond(res, 404, { error: "Chapitre introuvable." });

        const signed = await serviceRequest(
            `/storage/v1/object/sign/muyambili-pdfs/${chapter.storage_path}`,
            { method: "POST", body: JSON.stringify({ expiresIn: 300 }) }
        );
        const { url: supabaseUrl } = config();
        const fileUrl = /^https?:\/\//i.test(signed.signedURL)
            ? new URL(signed.signedURL)
            : new URL(`/storage/v1${signed.signedURL.startsWith("/") ? signed.signedURL : `/${signed.signedURL}`}`, supabaseUrl);
        const file = await fetch(fileUrl, {
            headers: req.headers.range ? { Range: req.headers.range } : {}
        });
        if (!file.ok) throw new Error("Le fichier privé est absent du stockage.");

        const buffer = Buffer.from(await file.arrayBuffer());
        res.setHeader("Content-Type", file.headers.get("content-type") || "application/pdf");
        if (file.headers.get("content-length")) {
            res.setHeader("Content-Length", file.headers.get("content-length"));
        } else {
            res.setHeader("Content-Length", String(buffer.length));
        }
        if (file.headers.get("content-range")) res.setHeader("Content-Range", file.headers.get("content-range"));
        res.setHeader("Accept-Ranges", file.headers.get("accept-ranges") || "bytes");
        res.setHeader("Content-Disposition", `inline; filename="${itemId}-chapitre-${chapterIndex + 1}.pdf"`);
        res.setHeader("Cache-Control", "private, no-store");
        res.status(file.status).send(buffer);
    } catch (error) {
        console.error("Erreur d'accès au PDF:", error.message);
        respond(res, 503, { error: "Impossible de charger ce chapitre. Veuillez réessayer." });
    }
};
