const catalog = {
    b1: [{ storagePath: "b1/chapter-1.pdf", title: "Poème" }],
    b2: [{ storagePath: "b2/chapter-1.pdf", title: "Poème" }]
};

function isValidItemId(value) {
    return typeof value === "string" && ["b1", "b2", "m1", "a1"].includes(value);
}

function getChapter(itemId, chapterIndex) {
    if (!Object.hasOwn(catalog, itemId) || !Number.isSafeInteger(chapterIndex)) return null;
    return catalog[itemId][chapterIndex] || null;
}

module.exports = { catalog, getChapter, isValidItemId };
