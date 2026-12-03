import { filterItems, normalizeSearchText } from "./search.mjs";

const data = { books: [], mangas: [], articles: [] };

const allItems = () => [...data.books, ...data.mangas, ...data.articles];
const findItem = id => allItems().find(item => item.id === id);

async function loadWorks() {
    const result = await api("/api/works");
    data.books = result.works.filter(work => work.type === "roman");
    data.mangas = result.works.filter(work => work.type === "manga");
    data.articles = result.works.filter(work => work.type === "article");
}

let currentUser = null;
let currentPageId = "homePage";
let descriptionOrigin = "homePage";
let currentBook = null;
let currentChapterIndex = 0;
let currentPdf = null;
let activeLoadingTask = null;
let activeRenderTask = null;
let renderSequence = 0;
let pdfLoadSequence = 0;
let currentPageNum = 1;
let currentScale = 1.2;
let recoveryAccessToken = "";
let searchTimer = null;
let toastTimer = null;
const viewsCache = new Map();
const emptyUserData = () => ({ favorites: [], ratings: {}, history: [] });
let userData = emptyUserData();

async function api(path, options = {}) {
    const response = await fetch(path, {
        method: options.method || "GET",
        credentials: "same-origin",
        headers: {
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        },
        ...(options.body ? { body: JSON.stringify(options.body) } : {})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Une erreur est survenue. Veuillez réessayer.");
    return result;
}

function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
}

function icon(className, label) {
    const element = node("i", className);
    if (label) element.setAttribute("aria-label", label);
    element.setAttribute("aria-hidden", "true");
    return element;
}

function showToast(message, type = "success") {
    const container = document.getElementById("toastContainer");
    const toast = node("div", `toast ${type}`);
    toast.setAttribute("role", type === "error" ? "alert" : "status");
    const icons = {
        success: "fas fa-check-circle",
        error: "fas fa-exclamation-circle",
        warning: "fas fa-exclamation-triangle"
    };
    toast.append(icon(icons[type] || icons.success));
    toast.append(node("span", "", message));
    container.append(toast);
    requestAnimationFrame(() => toast.classList.add("show"));
    window.setTimeout(() => {
        toast.classList.remove("show");
        window.setTimeout(() => toast.remove(), 300);
    }, 3500);
}

function updateUserInterface() {
    const avatar = document.getElementById("userAvatar");
    const menu = document.getElementById("userMenuContent");
    avatar.replaceChildren();
    if (currentUser) avatar.textContent = currentUser.username.slice(0, 1).toLocaleUpperCase("fr");
    else avatar.append(icon("fas fa-user"));
    avatar.setAttribute("aria-label", currentUser
        ? `Menu du compte de ${currentUser.username}`
        : "Compte — visiteur non connecté");
    avatar.classList.toggle("visitor-avatar", !currentUser);
    menu.replaceChildren();

    const info = node("div", "user-info");
    info.append(node("strong", "", currentUser ? currentUser.username : "Visiteur"));
    info.append(node("small", "", currentUser ? currentUser.email : "Non connecté"));
    menu.append(info);
    if (currentUser) {
        menu.append(menuLink("Mes favoris", "libraryPage", "fas fa-heart"));
        menu.append(menuAction("Déconnexion", "logout", "fas fa-sign-out-alt"));
        menu.append(menuAction("Supprimer mon compte", "delete-account", "fas fa-user-times"));
    } else {
        menu.append(menuAction("Connexion", "login", "fas fa-sign-in-alt"));
        menu.append(menuAction("Inscription", "register", "fas fa-user-plus"));
    }
    updateProtectedContent();
}

function menuLink(label, pageId, iconClass) {
    const link = node("a", "user-menu-item", "");
    link.href = routeForPage(pageId);
    link.dataset.page = pageId;
    link.append(icon(iconClass), document.createTextNode(` ${label}`));
    return link;
}

function menuAction(label, action, iconClass) {
    const button = node("button", "user-menu-item", "");
    button.type = "button";
    button.dataset.action = action;
    button.append(icon(iconClass), document.createTextNode(` ${label}`));
    return button;
}

async function refreshUserData() {
    if (!currentUser) {
        userData = emptyUserData();
        return;
    }
    const library = await api("/api/library");
    userData = {
        favorites: (library.favorites || []).map(row => row.item_id),
        ratings: Object.fromEntries((library.ratings || []).map(row => [row.item_id, row.rating])),
        history: (library.history || []).map(row => ({
            itemId: row.item_id,
            chapterIndex: row.chapter_index,
            pageNumber: row.page_number,
            timestamp: row.updated_at
        }))
    };
}

async function loadCurrentUser() {
    try {
        const result = await api("/api/auth/session");
        currentUser = result.user;
        if (currentUser) await refreshUserData();
    } catch (error) {
        currentUser = null;
        userData = emptyUserData();
        showToast(error.message, "error");
    }
    updateUserInterface();
}

async function login(email, password) {
    const result = await api("/api/auth/login", { method: "POST", body: { email, password } });
    currentUser = result.user;
    await refreshUserData();
    updateUserInterface();
    return result;
}

async function register(username, email, password) {
    return api("/api/auth/register", {
        method: "POST",
        body: { username, email, password }
    });
}

async function logout() {
    try {
        await api("/api/auth/logout", { method: "POST", body: {} });
        currentUser = null;
        userData = emptyUserData();
        updateUserInterface();
        showPage("homePage");
        showToast("Déconnexion réussie.", "success");
    } catch (error) {
        currentUser = null;
        userData = emptyUserData();
        updateUserInterface();
        showToast(error.message, "error");
    }
}

function showAuthModal(tab = "login") {
    const modal = document.getElementById("authModal");
    modal.classList.add("active");
    modal.setAttribute("aria-hidden", "false");
    switchAuthTab(tab);
    modal.querySelector(".auth-form.active input:not([type=hidden])")?.focus();
}

function hideAuthModal() {
    const modal = document.getElementById("authModal");
    modal.classList.remove("active");
    modal.setAttribute("aria-hidden", "true");
    ["loginForm", "registerForm", "recoverForm", "passwordResetForm"].forEach(id => {
        document.getElementById(id).reset();
    });
    hideErrors();
    recoveryAccessToken = "";
    document.getElementById("userAvatar").focus();
}

function switchAuthTab(tab) {
    hideErrors();
    document.querySelectorAll(".auth-tab").forEach(button => {
        button.classList.toggle("active", button.dataset.tab === tab);
    });
    document.querySelectorAll(".auth-form").forEach(form => form.classList.remove("active"));
    const form = document.getElementById(`${tab}Form`);
    if (form) form.classList.add("active");
}

function showError(elementId, message) {
    const error = document.getElementById(elementId);
    error.textContent = message;
    error.classList.add("show");
}

function hideErrors() {
    document.querySelectorAll(".auth-error").forEach(error => {
        error.classList.remove("show");
        error.textContent = "";
    });
}

function toggleUserMenu() {
    const menu = document.getElementById("userMenu");
    const isOpen = menu.classList.toggle("active");
    document.getElementById("userAvatar").setAttribute("aria-expanded", String(isOpen));
}

async function submitLogin(event) {
    event.preventDefault();
    hideErrors();
    try {
        const result = await login(
            document.getElementById("loginEmail").value,
            document.getElementById("loginPassword").value
        );
        hideAuthModal();
        showToast(`Bienvenue, ${result.user.username || result.user.email}.`, "success");
    } catch (error) {
        showError("loginError", error.message);
    }
}

async function submitRegister(event) {
    event.preventDefault();
    hideErrors();
    const username = document.getElementById("registerName").value.trim();
    const email = document.getElementById("registerEmail").value.trim();
    const password = document.getElementById("registerPassword").value;
    if (password !== document.getElementById("confirmPassword").value) {
        return showError("registerError", "Les mots de passe ne correspondent pas.");
    }
    if (password.length < 12) {
        return showError("registerError", "Le mot de passe doit contenir au moins 12 caractères.");
    }
    try {
        const result = await register(username, email, password);
        document.getElementById("registerForm").reset();
        hideAuthModal();
        showToast(result.message, "success");
    } catch (error) {
        showError("registerError", error.message);
    }
}

async function submitRecovery(event) {
    event.preventDefault();
    hideErrors();
    try {
        const result = await api("/api/auth/recover", {
            method: "POST",
            body: { email: document.getElementById("recoverEmail").value.trim() }
        });
        showError("recoverError", result.message);
    } catch (error) {
        showError("recoverError", error.message);
    }
}

async function submitPasswordReset(event) {
    event.preventDefault();
    hideErrors();
    const password = document.getElementById("newPassword").value;
    if (password.length < 12) return showError("passwordResetError", "12 caractères minimum sont requis.");
    try {
        const result = await api("/api/auth/password", {
            method: "POST",
            body: { accessToken: recoveryAccessToken, password }
        });
        history.replaceState(null, "", `${location.pathname}${location.search}`);
        hideAuthModal();
        showAuthModal("login");
        showError("loginError", result.message);
    } catch (error) {
        showError("passwordResetError", error.message);
    }
}

async function deleteAccount() {
    if (!window.confirm("Supprimer définitivement votre compte et vos données de lecture ?")) return;
    try {
        await api("/api/auth/delete", { method: "DELETE" });
        currentUser = null;
        userData = emptyUserData();
        updateUserInterface();
        showPage("homePage");
        showToast("Votre compte a été supprimé.", "success");
    } catch (error) {
        showToast(error.message, "error");
    }
}

function openDescription(itemId, updateHistory = true) {
    const item = findItem(itemId);
    if (!item) return;
    if (currentPageId !== "descriptionPage" && currentPageId !== "readerPage") {
        descriptionOrigin = currentPageId;
    }
    currentBook = item;
    const cover = document.getElementById("descCover");
    cover.src = item.cover;
    cover.alt = `Couverture de ${item.title}`;
    const content = document.getElementById("descriptionContent");
    content.replaceChildren();

    const info = node("div", "book-info");
    const heading = node("div", "detail-heading");
    heading.append(node("h1", "", item.title));
    if (currentUser) heading.append(createFavoriteButton(item.id));
    info.append(heading);

    const meta = node("div", "book-meta");
    meta.append(metaItem("fas fa-user", item.author));
    meta.append(metaItem("fas fa-tag", item.genre));
    const views = node("span", "item-total-views", "Chargement des vues…");
    views.dataset.viewsFor = item.id;
    meta.append(views);
    info.append(meta);

    const description = node("div", "book-description");
    description.append(node("p", "", item.description));
    info.append(description);
    if (currentUser) {
        const rating = node("div", "detail-rating");
        rating.append(node("strong", "", "Votre note : "));
        rating.append(createRating(item.id));
        info.append(rating);
    }
    content.append(info);

    if (item.chapters.length) {
        const section = node("div", "chapters-section");
        section.append(node("h2", "", "Chapitres"));
        item.chapters.forEach((chapter, index) => {
            const button = node("button", `chapter-btn ${currentUser ? "" : "chapter-locked"}`);
            button.type = "button";
            button.dataset.action = "open-chapter";
            button.dataset.itemId = item.id;
            button.dataset.chapterIndex = String(index);
            button.append(node("span", "", chapter.title));
            const count = node("span", "chapter-views", "—");
            count.dataset.chapterViewsFor = `${item.id}-${index}`;
            button.append(count);
            if (!currentUser) {
                button.title = "Connectez-vous pour lire";
                button.setAttribute("aria-label", `${chapter.title}, connexion requise`);
                button.append(icon("fas fa-lock lock-icon"));
            }
            section.append(button);
        });
        content.append(section);
    }
    showPage("descriptionPage", updateHistory);
    loadViews(item.id);
    item.chapters.forEach((_, index) => loadViews(item.id, index));
}

function metaItem(iconClass, text) {
    const span = node("span");
    span.append(icon(iconClass), document.createTextNode(` ${text}`));
    return span;
}

function createFavoriteButton(itemId) {
    const active = userData.favorites.includes(itemId);
    const button = node("button", `favorite-btn ${active ? "active" : ""}`);
    button.type = "button";
    button.dataset.action = "toggle-favorite";
    button.dataset.itemId = itemId;
    button.setAttribute("aria-label", active ? "Retirer des favoris" : "Ajouter aux favoris");
    button.setAttribute("aria-pressed", String(active));
    button.append(icon("fas fa-heart"));
    return button;
}

function createRating(itemId) {
    const group = node("div", "rating");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", `Noter ${findItem(itemId)?.title || "cette œuvre"}`);
    const rating = userData.ratings[itemId] || 0;
    for (let score = 1; score <= 5; score += 1) {
        const button = node("button", `rating-star ${score <= rating ? "active" : ""}`);
        button.type = "button";
        button.dataset.action = "rate-item";
        button.dataset.itemId = itemId;
        button.dataset.rating = String(score);
        button.setAttribute("aria-label", `${score} étoile${score > 1 ? "s" : ""} sur 5`);
        button.setAttribute("aria-pressed", String(score === rating));
        button.append(icon("fas fa-star"));
        group.append(button);
    }
    return group;
}

async function toggleFavorite(itemId) {
    if (!currentUser) return showAuthModal("login");
    const favorite = !userData.favorites.includes(itemId);
    try {
        await api("/api/favorites", { method: "PUT", body: { itemId, favorite } });
        userData.favorites = favorite
            ? [...userData.favorites, itemId]
            : userData.favorites.filter(id => id !== itemId);
        showToast(favorite ? "Ajouté aux favoris." : "Retiré des favoris.", "success");
        refreshVisibleLists();
    } catch (error) {
        showToast(error.message, "error");
    }
}

async function rateItem(itemId, rating) {
    if (!currentUser) return showAuthModal("login");
    try {
        await api("/api/rating", { method: "POST", body: { itemId, rating } });
        userData.ratings[itemId] = rating;
        showToast(`Noté ${rating} étoile${rating > 1 ? "s" : ""}.`, "success");
        refreshVisibleLists();
    } catch (error) {
        showToast(error.message, "error");
    }
}

function refreshVisibleLists() {
    if (currentPageId === "homePage") {
        renderList("booksList", data.books);
        renderList("mangaList", data.mangas, "Les mangas arrivent bientôt.");
        renderList("articlesList", data.articles, "Les articles arrivent bientôt.");
    } else if (currentPageId === "booksPage") renderList("booksPageList", data.books);
    else if (currentPageId === "mangaPage") renderList("mangaPageList", data.mangas, "Les mangas arrivent bientôt.");
    else if (currentPageId === "articlesPage") renderList("articlesPageList", data.articles, "Les articles arrivent bientôt.");
    else if (currentPageId === "searchPage") runSearch(document.getElementById("searchInput").value);
    else if (currentPageId === "libraryPage") updateProtectedContent();
    else if (currentPageId === "descriptionPage") openDescription(findDescriptionItemId());
}

function findDescriptionItemId() {
    const title = document.querySelector("#descriptionContent h1")?.textContent;
    return allItems().find(item => item.title === title)?.id;
}

function renderList(containerId, items, emptyMessage = "Aucun contenu disponible pour le moment.") {
    const container = document.getElementById(containerId);
    if (!container) return;
    if (!items.length) {
        const empty = node("div", "empty-state grid-empty");
        empty.append(icon("fas fa-book-open"), node("h3", "", emptyMessage));
        if (containerId === "mangaList" || containerId === "mangaPageList") {
            const image = node("img", "empty-illustration");
            image.src = "/assets/images/logo.png";
            image.alt = "";
            image.loading = "lazy";
            empty.prepend(image);
        }
        container.replaceChildren(empty);
        return;
    }
    const fragment = document.createDocumentFragment();
    items.forEach(item => fragment.append(createCard(item)));
    container.replaceChildren(fragment);
    items.forEach(item => loadViews(item.id));
}

function createCard(item) {
    const card = node("article", "item-card");
    const open = node("a", "card-open");
    open.href = `/oeuvre/${encodeURIComponent(item.slug)}`;
    open.dataset.action = "description";
    open.dataset.itemId = item.id;
    const cover = node("img");
    cover.src = item.cover;
    cover.alt = `Couverture de ${item.title}`;
    cover.loading = "lazy";
    cover.width = 300;
    cover.height = 400;
    open.append(cover);
    const details = node("div", "card-content");
    details.append(node("h3", "", item.title), node("p", "", item.author));
    const meta = node("div", "card-meta");
    meta.append(node("p", "genre", item.genre));
    const views = node("span", "views-badge item-total-views", "— vues");
    views.dataset.viewsFor = item.id;
    meta.append(views);
    details.append(meta);
    open.append(details);
    card.append(open);
    card.append(createFavoriteButton(item.id));
    if (currentUser) card.append(createRating(item.id));
    return card;
}

async function loadViews(itemId, chapterIndex = null) {
    const key = chapterIndex === null ? itemId : `${itemId}-chapter-${chapterIndex}`;
    if (!viewsCache.has(key)) {
        const chapter = chapterIndex === null ? "" : `&chapterIndex=${chapterIndex}`;
        const pending = api(`/api/views?itemId=${encodeURIComponent(itemId)}${chapter}`)
            .then(result => result.views)
            .catch(error => {
                viewsCache.delete(key);
                console.error("Chargement des vues impossible:", error.message);
                return null;
            });
        viewsCache.set(key, pending);
    }
    const count = await viewsCache.get(key);
    const selector = chapterIndex === null
        ? `[data-views-for="${CSS.escape(itemId)}"]`
        : `[data-chapter-views-for="${CSS.escape(`${itemId}-${chapterIndex}`)}"]`;
    document.querySelectorAll(selector).forEach(element => {
        element.textContent = count === null
            ? "Vues indisponibles"
            : `${count} vue${count === 1 ? "" : "s"}`;
    });
}

function updateProtectedContent() {
    const container = document.getElementById("libraryContent");
    container.replaceChildren();
    if (!currentUser) {
        const empty = node("div", "empty-state");
        empty.append(icon("fas fa-lock"), node("h3", "", "Contenu réservé aux membres"));
        empty.append(node("p", "", "Connectez-vous pour accéder à vos favoris et à votre historique."));
        const loginButton = node("button", "btn btn-primary", "Se connecter");
        loginButton.type = "button";
        loginButton.dataset.action = "login";
        empty.append(loginButton);
        container.append(empty);
        return;
    }

    const tabs = node("div", "library-tabs");
    const favoritesTab = node("button", "library-tab active", "Favoris");
    favoritesTab.type = "button";
    favoritesTab.dataset.libraryTab = "favorites";
    const historyTab = node("button", "library-tab", "Historique");
    historyTab.type = "button";
    historyTab.dataset.libraryTab = "history";
    tabs.append(favoritesTab, historyTab);
    container.append(tabs);

    const favoritesPanel = node("div", "tab-content active");
    favoritesPanel.id = "favoritesTab";
    const favorites = allItems().filter(item => userData.favorites.includes(item.id));
    renderListInto(favoritesPanel, favorites, "Aucun favori pour le moment.");
    const historyPanel = node("div", "tab-content");
    historyPanel.id = "historyTab";
    renderHistory(historyPanel);
    container.append(favoritesPanel, historyPanel);
}

function renderListInto(container, items, emptyMessage) {
    if (!items.length) {
        const empty = node("div", "empty-state");
        empty.append(icon("fas fa-heart"), node("h3", "", emptyMessage));
        container.append(empty);
        return;
    }
    const grid = node("div", "content-grid");
    items.forEach(item => grid.append(createCard(item)));
    container.append(grid);
    items.forEach(item => loadViews(item.id));
}

function renderHistory(container) {
    if (!userData.history.length) {
        const empty = node("div", "empty-state");
        empty.append(icon("fas fa-history"), node("h3", "", "Aucun historique"));
        empty.append(node("p", "", "Votre historique de lecture apparaîtra ici."));
        container.append(empty);
        return;
    }
    const fragment = document.createDocumentFragment();
    userData.history.forEach(entry => {
        const item = findItem(entry.itemId);
        if (!item) return;
        const row = node("button", "history-item");
        row.type = "button";
        row.dataset.action = "open-chapter";
        row.dataset.itemId = item.id;
        row.dataset.chapterIndex = String(entry.chapterIndex);
        row.append(node("h4", "", `${item.title} — ${item.chapters[entry.chapterIndex]?.title || "Lecture"}`));
        row.append(node("p", "", `Page ${entry.pageNumber || 1} · Lu le ${new Date(entry.timestamp).toLocaleDateString("fr-GA")}`));
        fragment.append(row);
    });
    container.append(fragment);
}

const PAGE_ROUTES = {
    homePage: "/",
    booksPage: "/romans",
    mangaPage: "/mangas",
    articlesPage: "/articles",
    libraryPage: "/favoris",
    contactPage: "/contact",
    searchPage: "/recherche"
};

function routeForPage(pageId) {
    return PAGE_ROUTES[pageId] || "/";
}

function showPage(pageId, updateHistory = true) {
    const page = document.getElementById(pageId);
    if (!page) return;
    let route = routeForPage(pageId);
    if (pageId === "descriptionPage" && currentBook?.slug) {
        route = `/oeuvre/${encodeURIComponent(currentBook.slug)}`;
    } else if (pageId === "readerPage" && currentBook?.slug) {
        route = `/lire/${encodeURIComponent(currentBook.slug)}/${currentChapterIndex + 1}`;
    }
    if (updateHistory && location.pathname !== route) history.pushState({}, "", route);
    currentPageId = pageId;
    document.getElementById("userMenu").classList.remove("active");
    document.getElementById("userAvatar").setAttribute("aria-expanded", "false");
    document.querySelectorAll(".page").forEach(section => {
        section.classList.toggle("active", section === page);
    });
    document.querySelectorAll(".nav-link").forEach(link => {
        link.classList.toggle("active", link.dataset.page === pageId);
    });

    if (pageId === "homePage") {
        renderList("booksList", data.books);
        renderList("mangaList", data.mangas, "Les mangas arrivent bientôt.");
        renderList("articlesList", data.articles, "Les articles arrivent bientôt.");
    } else if (pageId === "booksPage") renderList("booksPageList", data.books);
    else if (pageId === "mangaPage") renderList("mangaPageList", data.mangas, "Les mangas arrivent bientôt.");
    else if (pageId === "articlesPage") renderList("articlesPageList", data.articles, "Les articles arrivent bientôt.");
    else if (pageId === "libraryPage") updateProtectedContent();
    else if (pageId === "searchPage") runSearch(document.getElementById("searchInput").value);
}

function renderCurrentRoute() {
    const path = decodeURIComponent(location.pathname).replace(/\/+$/, "") || "/";
    const pageId = Object.entries(PAGE_ROUTES).find(([, route]) => route === path)?.[0];
    if (pageId) {
        showPage(pageId, false);
        return;
    }
    const workRoute = path.match(/^\/oeuvre\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
    if (workRoute) {
        const work = allItems().find(item => item.slug === workRoute[1]);
        if (work) return openDescription(work.id, false);
    }
    const readerRoute = path.match(/^\/lire\/([a-z0-9]+(?:-[a-z0-9]+)*)\/([1-9]\d*)$/);
    if (readerRoute) {
        const work = allItems().find(item => item.slug === readerRoute[1]);
        const chapterIndex = Number(readerRoute[2]) - 1;
        if (work?.chapters[chapterIndex]) return openChapter(work.id, chapterIndex, false);
    }
    if (path === "/connexion" || path === "/inscription") {
        showPage("homePage", false);
        showAuthModal(path === "/connexion" ? "login" : "register");
        return;
    }
    showPage("notFoundPage", false);
}

function runSearch(query) {
    const normalized = normalizeSearchText(query);
    const results = filterItems(allItems(), query);
    const container = document.getElementById("searchResults");
    if (results.length) return renderList("searchResults", results);
    const empty = node("div", "empty-state grid-empty");
    empty.append(icon("fas fa-search"), node("h3", "", normalized ? "Aucun résultat" : "Rechercher une œuvre"));
    empty.append(node("p", "", normalized
        ? "Aucun contenu ne correspond à votre recherche."
        : "Saisissez un titre, un auteur ou un genre."));
    container.replaceChildren(empty);
}

async function openChapter(itemId, chapterIndex, updateHistory = true) {
    if (!currentUser) {
        showAuthModal("login");
        showToast("Connectez-vous pour lire.", "warning");
        return;
    }
    const item = findItem(itemId);
    if (!item?.chapters[chapterIndex]) return;
    if (currentPageId !== "descriptionPage") openDescription(itemId, false);

    currentBook = item;
    currentChapterIndex = chapterIndex;
    document.getElementById("readerTitle").textContent = `${item.title} — ${item.chapters[chapterIndex].title}`;
    const progress = userData.history.find(entry => entry.itemId === itemId && entry.chapterIndex === chapterIndex);
    currentPageNum = progress?.pageNumber || 1;
    showPage("readerPage", updateHistory);
    await loadPDF(item, chapterIndex);
}

function ensurePdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (window.pdfJsPromise) return window.pdfJsPromise;
    window.pdfJsPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.min.js";
        script.onload = () => {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc =
                "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.4.120/pdf.worker.min.js";
            resolve(window.pdfjsLib);
        };
        script.onerror = () => {
            window.pdfJsPromise = null;
            reject(new Error("Le lecteur PDF n'a pas pu être chargé."));
        };
        document.head.append(script);
    });
    return window.pdfJsPromise;
}

function showPdfLoading(message = "Connexion sécurisée au document…") {
    const viewer = document.getElementById("pdfViewer");
    viewer.querySelectorAll("canvas, .pdf-error").forEach(element => element.remove());
    const loading = document.getElementById("pdfLoading");
    loading.hidden = false;
    document.getElementById("pdfLoadingText").textContent = message;
    document.getElementById("pdfProgressBar").value = 0;
}

async function loadPDF(item, chapterIndex) {
    const loadSequence = ++pdfLoadSequence;
    renderSequence += 1;
    if (activeRenderTask) {
        activeRenderTask.cancel();
        activeRenderTask = null;
    }
    if (activeLoadingTask) {
        activeLoadingTask.destroy().catch(error => console.error("Arrêt du chargement PDF impossible:", error));
        activeLoadingTask = null;
    }
    if (currentPdf) {
        await currentPdf.destroy().catch(() => {});
        currentPdf = null;
    }
    if (loadSequence !== pdfLoadSequence) return;
    showPdfLoading();
    document.getElementById("pageCount").textContent = "0";
    document.getElementById("pageNum").textContent = "1";
    document.getElementById("pageJump").value = "1";
    try {
        const pdfjsLib = await ensurePdfJs();
        if (loadSequence !== pdfLoadSequence) return;
        const loadingTask = pdfjsLib.getDocument({
            url: `/api/pdf?itemId=${encodeURIComponent(item.id)}&chapter=${chapterIndex}`,
            cMapUrl: "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.4.120/cmaps/",
            cMapPacked: true,
            disableAutoFetch: false,
            disableStream: false,
            disableRange: false,
            enableXfa: false
        });
        activeLoadingTask = loadingTask;
        loadingTask.onProgress = ({ loaded, total }) => {
            const percent = total > 0 ? Math.min(100, Math.round(loaded / total * 100)) : 0;
            document.getElementById("pdfProgressBar").value = percent;
            document.getElementById("pdfLoadingText").textContent = total > 0
                ? `Téléchargement : ${percent} %`
                : "Téléchargement du document…";
        };
        const pdf = await loadingTask.promise;
        if (activeLoadingTask !== loadingTask || loadSequence !== pdfLoadSequence) return;
        currentPdf = pdf;
        document.getElementById("pageCount").textContent = String(pdf.numPages);
        currentPageNum = Math.min(Math.max(currentPageNum, 1), pdf.numPages);
        document.getElementById("pageJump").max = String(pdf.numPages);
        await renderPage(currentPageNum);
    } catch (error) {
        if (loadSequence !== pdfLoadSequence) return;
        if (error?.name === "RenderingCancelledException" || error?.name === "AbortException") return;
        console.error("Erreur de chargement PDF:", error);
        showPdfError(error.message || "Impossible de charger le document.");
        showToast(error.message || "Erreur lors du chargement du PDF.", "error");
    }
}

function showPdfError(message) {
    const viewer = document.getElementById("pdfViewer");
    document.getElementById("pdfLoading").hidden = true;
    viewer.querySelector(".pdf-error")?.remove();
    const error = node("div", "pdf-error");
    error.append(icon("fas fa-exclamation-triangle"), node("p", "", message));
    const retry = node("button", "btn btn-outline", "Réessayer");
    retry.type = "button";
    retry.dataset.action = "retry-pdf";
    error.append(retry);
    viewer.append(error);
}

async function renderPage(pageNum) {
    if (!currentPdf || pageNum < 1 || pageNum > currentPdf.numPages) return;
    const sequence = ++renderSequence;
    if (activeRenderTask) {
        activeRenderTask.cancel();
        activeRenderTask = null;
    }
    try {
        const page = await currentPdf.getPage(pageNum);
        if (sequence !== renderSequence) return;
        const container = document.getElementById("pdfViewer");
        const width = Math.max(100, container.clientWidth - 80);
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = Math.min(currentScale, width / baseViewport.width);
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.id = "pdfCanvas";
        const context = canvas.getContext("2d", { alpha: false });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const task = page.render({
            canvasContext: context,
            viewport,
            intent: "display",
            renderInteractiveForms: false
        });
        activeRenderTask = task;
        document.getElementById("pdfLoading").hidden = false;
        document.getElementById("pdfLoadingText").textContent = `Rendu de la page ${pageNum}…`;
        await task.promise;
        if (sequence !== renderSequence) return;
        container.querySelectorAll("canvas, .pdf-error").forEach(element => element.remove());
        container.append(canvas);
        document.getElementById("pdfLoading").hidden = true;
        document.getElementById("pageNum").textContent = String(pageNum);
        document.getElementById("pageJump").value = String(pageNum);
        currentPageNum = pageNum;
        const readingItemId = currentBook.id;
        const readingChapterIndex = currentChapterIndex;
        api("/api/reading", {
            method: "POST",
            body: { itemId: readingItemId, chapterIndex: readingChapterIndex, pageNumber: pageNum }
        }).then(() => {
            viewsCache.delete(readingItemId);
            viewsCache.delete(`${readingItemId}-chapter-${readingChapterIndex}`);
            loadViews(readingItemId);
            loadViews(readingItemId, readingChapterIndex);
            const old = userData.history.findIndex(entry =>
                entry.itemId === readingItemId && entry.chapterIndex === readingChapterIndex);
            const entry = {
                itemId: readingItemId,
                chapterIndex: readingChapterIndex,
                pageNumber: pageNum,
                timestamp: new Date().toISOString()
            };
            if (old >= 0) userData.history.splice(old, 1);
            userData.history.unshift(entry);
            userData.history = userData.history.slice(0, 50);
        }).catch(error => showToast(error.message, "error"));
    } catch (error) {
        if (error?.name === "RenderingCancelledException" || sequence !== renderSequence) return;
        console.error("Erreur de rendu PDF:", error);
        showPdfError("Impossible d'afficher cette page. Réessayez.");
    }
}

function nextPage() {
    if (currentPdf && currentPageNum < currentPdf.numPages) renderPage(currentPageNum + 1);
}

function prevPage() {
    if (currentPageNum > 1) renderPage(currentPageNum - 1);
}

function zoomIn() {
    if (currentScale < 3) {
        currentScale = Math.min(3, Math.round((currentScale + 0.2) * 10) / 10);
        renderPage(currentPageNum);
    }
}

function zoomOut() {
    if (currentScale > 0.5) {
        currentScale = Math.max(0.5, Math.round((currentScale - 0.2) * 10) / 10);
        renderPage(currentPageNum);
    }
}

function resetZoom() {
    currentScale = 1.2;
    renderPage(currentPageNum);
}

async function fitToWidth() {
    if (!currentPdf) return;
    const page = await currentPdf.getPage(currentPageNum);
    currentScale = (document.getElementById("pdfViewer").clientWidth - 80) / page.getViewport({ scale: 1 }).width;
    currentScale = Math.max(0.5, Math.min(3, Math.round(currentScale * 10) / 10));
    renderPage(currentPageNum);
}

function downloadPDF() {
    if (!currentUser || !currentBook) return showAuthModal("login");
    const link = document.createElement("a");
    link.href = `/api/pdf?itemId=${encodeURIComponent(currentBook.id)}&chapter=${currentChapterIndex}`;
    link.download = `${currentBook.title.toLocaleLowerCase("fr").replace(/[^a-z0-9]+/g, "-")}-chapitre-${currentChapterIndex + 1}.pdf`;
    document.body.append(link);
    link.click();
    link.remove();
}

function initCarousel() {
    const carousel = document.querySelector(".hero-carousel");
    const slides = [...document.querySelectorAll(".hero-slide")];
    const indicators = [...document.querySelectorAll(".indicator")];
    if (!carousel || slides.length < 2) return;
    let active = 0;
    let interval = null;
    let touchStartX = 0;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const show = index => {
        active = (index + slides.length) % slides.length;
        slides.forEach((slide, i) => slide.classList.toggle("active", i === active));
        indicators.forEach((indicator, i) => {
            indicator.classList.toggle("active", i === active);
            indicator.setAttribute("aria-pressed", String(i === active));
        });
    };
    const pause = () => {
        if (interval !== null) window.clearInterval(interval);
        interval = null;
    };
    const resume = () => {
        pause();
        if (!reducedMotion && !document.hidden && !carousel.matches(":focus-within") &&
            !carousel.matches(":hover")) {
            interval = window.setInterval(() => show(active + 1), 6000);
        }
    };
    carousel.addEventListener("mouseenter", pause);
    carousel.addEventListener("mouseleave", resume);
    carousel.addEventListener("focusin", pause);
    carousel.addEventListener("focusout", resume);
    carousel.addEventListener("keydown", event => {
        if (event.key === "ArrowRight") show(active + 1);
        if (event.key === "ArrowLeft") show(active - 1);
    });
    carousel.addEventListener("touchstart", event => {
        touchStartX = event.changedTouches[0].screenX;
        pause();
    }, { passive: true });
    carousel.addEventListener("touchend", event => {
        const delta = event.changedTouches[0].screenX - touchStartX;
        if (Math.abs(delta) > 40) show(active + (delta < 0 ? 1 : -1));
        resume();
    }, { passive: true });
    document.addEventListener("visibilitychange", resume);
    carousel.dataset.showSlide = "ready";
    carousel.addEventListener("click", event => {
        const indicator = event.target.closest(".indicator");
        if (indicator) show(Number(indicator.dataset.slide));
        if (event.target.closest(".carousel-control.next")) show(active + 1);
        if (event.target.closest(".carousel-control.prev")) show(active - 1);
    });
    resume();
}

function handleAction(action, target) {
    switch (action) {
        case "description": openDescription(target.dataset.itemId); break;
        case "toggle-user-menu": toggleUserMenu(); break;
        case "toggle-favorite": toggleFavorite(target.dataset.itemId); break;
        case "rate-item": rateItem(target.dataset.itemId, Number(target.dataset.rating)); break;
        case "open-chapter": openChapter(target.dataset.itemId, Number(target.dataset.chapterIndex)); break;
        case "reader-back": history.back(); break;
        case "description-back":
            if (history.length > 1) history.back();
            else showPage(descriptionOrigin);
            break;
        case "previous-page": prevPage(); break;
        case "next-page": nextPage(); break;
        case "zoom-in": zoomIn(); break;
        case "zoom-out": zoomOut(); break;
        case "reset-zoom": resetZoom(); break;
        case "fit-width": fitToWidth().catch(error => showToast(error.message, "error")); break;
        case "download-pdf": downloadPDF(); break;
        case "retry-pdf": if (currentBook) loadPDF(currentBook, currentChapterIndex); break;
        case "login": showAuthModal("login"); break;
        case "register": showAuthModal("register"); break;
        case "logout": logout(); break;
        case "delete-account": deleteAccount(); break;
        default: break;
    }
}

async function init() {
    let savedTheme = null;
    try {
        localStorage.removeItem("muyambili_users");
        localStorage.removeItem("muyambili_current_user");
        savedTheme = localStorage.getItem("muyambili_theme");
    } catch (error) {
        console.error("Le stockage local du navigateur est indisponible:", error);
    }
    if (savedTheme === "light" || savedTheme === "dark") {
        document.documentElement.setAttribute("data-theme", savedTheme);
    }
    updateThemeIcon();
    updateUserInterface();
    try {
        await loadWorks();
    } catch (error) {
        console.error("Chargement du catalogue impossible:", error.message);
        showToast(error.message, "error");
    }
    await loadCurrentUser();
    renderCurrentRoute();
    initCarousel();
    window.addEventListener("popstate", renderCurrentRoute);

    const hash = new URLSearchParams(location.hash.slice(1));
    if (hash.get("type") === "recovery" && hash.get("access_token")) {
        recoveryAccessToken = hash.get("access_token");
        showAuthModal("passwordReset");
    } else if (new URLSearchParams(location.search).get("reset") === "1") {
        showAuthModal("recover");
    }

    document.getElementById("loginForm").addEventListener("submit", submitLogin);
    document.getElementById("registerForm").addEventListener("submit", submitRegister);
    document.getElementById("recoverForm").addEventListener("submit", submitRecovery);
    document.getElementById("passwordResetForm").addEventListener("submit", submitPasswordReset);
    document.getElementById("contactForm").addEventListener("submit", async event => {
        event.preventDefault();
        const form = event.currentTarget;
        const submit = form.querySelector('[type="submit"]');
        submit.disabled = true;
        try {
            const fields = new FormData(form);
            const result = await api("/api/contact", {
                method: "POST",
                body: {
                    name: fields.get("name"),
                    email: fields.get("email"),
                    message: fields.get("message"),
                    website: fields.get("website")
                }
            });
            form.reset();
            showToast(result.message, "success");
        } catch (error) {
            showToast(error.message, "error");
        } finally {
            submit.disabled = false;
        }
    });
    document.getElementById("pageJump").addEventListener("change", event => {
        const page = Number(event.currentTarget.value);
        if (Number.isInteger(page) && currentPdf && page >= 1 && page <= currentPdf.numPages) renderPage(page);
        else event.currentTarget.value = String(currentPageNum);
    });
    document.getElementById("searchInput").addEventListener("input", event => {
        window.clearTimeout(searchTimer);
        searchTimer = window.setTimeout(() => {
            runSearch(event.currentTarget.value);
            showPage("searchPage");
        }, 180);
    });
    document.getElementById("themeToggle").addEventListener("click", toggleTheme);
    document.getElementById("themeToggleMobile").addEventListener("click", toggleTheme);
    document.getElementById("userAvatar").addEventListener("click", toggleUserMenu);
    document.getElementById("favoritesBtn").addEventListener("click", () => {
        if (currentUser) showPage("libraryPage");
        else showAuthModal("login");
    });
    document.getElementById("authModal").addEventListener("click", event => {
        if (event.target.id === "authModal") hideAuthModal();
        const tab = event.target.closest("[data-auth-tab]");
        if (tab) {
            event.preventDefault();
            switchAuthTab(tab.dataset.authTab);
        }
        const authTab = event.target.closest(".auth-tab");
        if (authTab) switchAuthTab(authTab.dataset.tab);
    });
    document.addEventListener("click", event => {
        const target = event.target.closest("[data-action], .nav-link, .view-all, [data-library-tab]");
        if (target) {
            if (target.matches(".nav-link, .view-all")) {
                event.preventDefault();
                if (target.dataset.page === "libraryPage" && !currentUser) return showAuthModal("login");
                showPage(target.dataset.page);
            } else if (target.dataset.libraryTab) {
                document.querySelectorAll(".library-tab").forEach(tab =>
                    tab.classList.toggle("active", tab === target));
                document.querySelectorAll(".tab-content").forEach(panel =>
                    panel.classList.toggle("active", panel.id === `${target.dataset.libraryTab}Tab`));
            } else {
                if (target.matches("a[data-action]")) event.preventDefault();
                handleAction(target.dataset.action, target);
            }
        }
        const menu = document.getElementById("userMenu");
        if (!menu.contains(event.target) && !document.getElementById("userAvatar").contains(event.target)) {
            menu.classList.remove("active");
            document.getElementById("userAvatar").setAttribute("aria-expanded", "false");
        }
    });
    document.addEventListener("keydown", event => {
        const modal = document.getElementById("authModal");
        if (event.key === "Escape" && modal.classList.contains("active")) {
            hideAuthModal();
            return;
        }
        if (modal.classList.contains("active") && event.key === "Tab") {
            const focusable = [...modal.querySelectorAll("button:not([disabled]), input:not([disabled]), a[href]")]
                .filter(element => element.offsetParent !== null);
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
        if (currentPageId === "readerPage" && !event.target.matches("input, textarea, select")) {
            if (event.key === "ArrowRight") nextPage();
            if (event.key === "ArrowLeft") prevPage();
        }
    });
}

function toggleTheme() {
    const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try {
        localStorage.setItem("muyambili_theme", next);
    } catch (error) {
        console.error("Le thème ne peut pas être mémorisé:", error);
    }
    updateThemeIcon();
}

function updateThemeIcon() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    document.querySelectorAll("#themeToggle i, #themeToggleMobile i").forEach(element => {
        element.className = dark ? "fas fa-sun" : "fas fa-moon";
    });
    document.querySelectorAll("#themeToggle span").forEach(element => {
        element.textContent = dark ? "Mode clair" : "Mode sombre";
    });
}

init().catch(error => {
    console.error("Initialisation de MUYAMBILI impossible:", error);
    showToast("Le site n'a pas pu être initialisé. Actualisez la page.", "error");
});
