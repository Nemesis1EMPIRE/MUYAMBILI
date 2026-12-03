const { serviceRequest } = require("./backend");

function isValidItemId(value) {
    return typeof value === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(value);
}

async function getPublishedWork(itemId) {
    if (!isValidItemId(itemId)) return null;
    const works = await serviceRequest(
        `/rest/v1/works?select=id,slug,type,title,author,genre,cover,description,status&status=eq.published&id=eq.${encodeURIComponent(itemId)}&limit=1`
    );
    return works[0] || null;
}

async function getPublishedChapter(itemId, chapterIndex) {
    if (!Number.isSafeInteger(chapterIndex) || chapterIndex < 0) return null;
    const work = await getPublishedWork(itemId);
    if (!work) return null;
    const chapters = await serviceRequest(
        `/rest/v1/chapters?select=id,title,chapter_order,storage_path&work_id=eq.${encodeURIComponent(itemId)}&chapter_order=eq.${chapterIndex + 1}&is_published=eq.true&limit=1`
    );
    return chapters[0] || null;
}

module.exports = { getPublishedChapter, getPublishedWork, isValidItemId };
