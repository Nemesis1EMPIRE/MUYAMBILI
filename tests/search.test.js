const test = require("node:test");
const assert = require("node:assert/strict");
const items = [
    { title: "Étrange sens", author: "Dr DOOM", genre: "Poésie" },
    { title: "Plumes Brûlées", author: "Dr DOOM", genre: "Poésie" },
    { title: "Le Gabon aujourd'hui", author: "Une autrice", genre: "Article" }
];

test("search is case-insensitive and ignores French accents", async () => {
    const { filterItems } = await import("../js/search.mjs");
    assert.deepEqual(filterItems(items, "etrange"), [items[0]]);
    assert.deepEqual(filterItems(items, "POESIE"), [items[0], items[1]]);
});

test("search matches title, author and genre and returns no results for blank queries", async () => {
    const { filterItems, normalizeSearchText } = await import("../js/search.mjs");
    assert.deepEqual(filterItems(items, "doom"), [items[0], items[1]]);
    assert.deepEqual(filterItems(items, "   "), []);
    assert.equal(normalizeSearchText("Étrange"), "etrange");
});
