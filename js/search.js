(function attachSearchHelpers(root, factory) {
    const helpers = factory();
    if (typeof module !== "undefined" && module.exports) module.exports = helpers;
    else root.MuyambiliSearch = helpers;
}(globalThis, function createSearchHelpers() {
    function normalizeSearchText(value) {
        return String(value)
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .toLocaleLowerCase("fr")
            .trim();
    }

    function filterItems(items, query) {
        const normalized = normalizeSearchText(query);
        if (!normalized) return [];
        return items.filter(item =>
            normalizeSearchText(`${item.title} ${item.author} ${item.genre}`).includes(normalized)
        );
    }

    return { filterItems, normalizeSearchText };
}));
