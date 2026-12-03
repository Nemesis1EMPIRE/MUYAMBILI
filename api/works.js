const { method, respond, serviceRequest } = require("../lib/backend");

const TYPES = new Set(["roman", "manga", "article"]);
const VALID_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

module.exports = async function handler(req, res) {
    if (!method(req, res, ["GET"])) return;
    const slug = req.query?.slug;
    const type = req.query?.type;
    if ((slug !== undefined && (typeof slug !== "string" || !VALID_SLUG.test(slug))) ||
        (type !== undefined && (typeof type !== "string" || !TYPES.has(type)))) {
        return respond(res, 400, { error: "Filtres de catalogue invalides." });
    }

    try {
        const filters = [
            "select=id,slug,type,title,author,genre,cover,description,status,created_at",
            "status=eq.published",
            "order=created_at.desc",
            "limit=1000"
        ];
        if (slug) filters.push(`slug=eq.${encodeURIComponent(slug)}`);
        if (type) filters.push(`type=eq.${encodeURIComponent(type)}`);
        const works = await serviceRequest(`/rest/v1/works?${filters.join("&")}`);
        if (!works.length) return respond(res, 200, { works: [] });

        const ids = works.map(work => work.id);
        const chapters = await serviceRequest(
            `/rest/v1/chapters?select=id,work_id,title,chapter_order&is_published=eq.true&work_id=in.${encodeURIComponent(`(${ids.join(",")})`)}&order=chapter_order.asc`
        );
        const chaptersByWork = new Map();
        chapters.forEach(chapter => {
            const grouped = chaptersByWork.get(chapter.work_id) || [];
            grouped.push({
                id: chapter.id,
                title: chapter.title,
                order: chapter.chapter_order
            });
            chaptersByWork.set(chapter.work_id, grouped);
        });

        respond(res, 200, {
            works: works.map(work => ({
                id: work.id,
                slug: work.slug,
                type: work.type,
                title: work.title,
                author: work.author,
                genre: work.genre,
                cover: work.cover,
                description: work.description,
                chapters: chaptersByWork.get(work.id) || []
            }))
        });
    } catch (error) {
        console.error("Erreur de chargement du catalogue:", error.message);
        respond(res, 503, { error: "Le catalogue est temporairement indisponible." });
    }
};
