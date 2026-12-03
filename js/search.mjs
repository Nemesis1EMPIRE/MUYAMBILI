export function normalizeSearchText(value) {
    return String(value)
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLocaleLowerCase("fr")
        .trim();
}

export function filterItems(items, query) {
    const normalized = normalizeSearchText(query);
    if (!normalized) return [];
    return items.filter(item =>
        normalizeSearchText(`${item.title} ${item.author} ${item.genre}`).includes(normalized)
    );
}
