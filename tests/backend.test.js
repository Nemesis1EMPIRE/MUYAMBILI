const test = require("node:test");
const assert = require("node:assert/strict");
const { setSessionCookie } = require("../lib/backend");
const loginHandler = require("../api/auth/login");
const pdfHandler = require("../api/pdf");
const contactHandler = require("../api/contact");
const worksHandler = require("../api/works");
const favoriteHandler = require("../api/favorites");
const ratingHandler = require("../api/rating");
const readingHandler = require("../api/reading");

process.env.SUPABASE_URL = "https://example.supabase.co";
process.env.SUPABASE_ANON_KEY = "test-anon";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service";
process.env.RATE_LIMIT_SECRET = "test-only-rate-limit-secret";
process.env.NODE_ENV = "test";

function responseStub() {
    return {
        headers: {},
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(body) {
            this.body = body;
            return this;
        },
        send(body) {
            this.body = body;
            return this;
        },
        setHeader(name, value) {
            this.headers[name] = value;
        }
    };
}

function fetchResponse(body, status = 200, headers = {}) {
    return new Response(JSON.stringify(body), { status, headers });
}

test("login issues an HttpOnly SameSite cookie and never returns credentials", async () => {
    const originalFetch = global.fetch;
    global.fetch = async url => {
        if (String(url).includes("consume_rate_limit")) return fetchResponse(true);
        return fetchResponse({
            access_token: "access-token",
            refresh_token: "refresh-token",
            user: {
                id: "user-1",
                email: "reader@example.com",
                email_confirmed_at: "2026-01-01T00:00:00.000Z",
                user_metadata: { username: "Lecteur" }
            }
        });
    };
    try {
        const res = responseStub();
        await loginHandler({
            method: "POST",
            headers: { origin: "https://muyambili.test", host: "muyambili.test", "x-forwarded-for": "192.0.2.1" },
            body: { email: "reader@example.com", password: "passphrase-test" }
        }, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.body.user.username, "Lecteur");
        assert.equal(JSON.stringify(res.body).includes("passphrase-test"), false);
        assert.match(res.headers["Set-Cookie"], /HttpOnly/);
        assert.match(res.headers["Set-Cookie"], /SameSite=Lax/);
    } finally {
        global.fetch = originalFetch;
    }
});

test("invalid login input is rejected before contacting providers", async () => {
    const originalFetch = global.fetch;
    global.fetch = () => {
        throw new Error("Fetch should not run");
    };
    try {
        const res = responseStub();
        await loginHandler({
            method: "POST",
            headers: { origin: "https://muyambili.test", host: "muyambili.test" },
            body: { email: "not-an-email", password: "x" }
        }, res);
        assert.equal(res.statusCode, 400);
    } finally {
        global.fetch = originalFetch;
    }
});

test("PDF endpoint rejects anonymous requests before touching storage", async () => {
    const originalFetch = global.fetch;
    global.fetch = () => {
        throw new Error("Storage must not be accessed");
    };
    try {
        const res = responseStub();
        await pdfHandler({
            method: "GET",
            headers: {},
            query: { itemId: "b1", chapter: "0" }
        }, res);
        assert.equal(res.statusCode, 401);
    } finally {
        global.fetch = originalFetch;
    }
});

test("favorite, rating and reading mutations require a server-verified session", async () => {
    const originalFetch = global.fetch;
    global.fetch = () => {
        throw new Error("Anonymous mutations must not contact the database");
    };
    const requests = [
        [favoriteHandler, "PUT", { itemId: "b1", favorite: true }],
        [ratingHandler, "POST", { itemId: "b1", rating: 5 }],
        [readingHandler, "POST", { itemId: "b1", chapterIndex: 0, pageNumber: 1 }]
    ];
    try {
        for (const [handler, method, body] of requests) {
            const res = responseStub();
            await handler({
                method,
                headers: { origin: "https://muyambili.test", host: "muyambili.test" },
                body
            }, res);
            assert.equal(res.statusCode, 401);
        }
    } finally {
        global.fetch = originalFetch;
    }
});

test("authenticated PDF requests are proxied from the private storage bucket", async () => {
    const originalFetch = global.fetch;
    const pdfBytes = Buffer.from("%PDF-test");
    const cookieResponse = responseStub();
    setSessionCookie(cookieResponse, {
        access_token: "valid-access",
        refresh_token: "valid-refresh"
    });
    const cookie = cookieResponse.headers["Set-Cookie"].split(";")[0];
    let privateStorageUrl = "";

    global.fetch = async (url, options = {}) => {
        const target = String(url);
        if (target.endsWith("/auth/v1/user")) {
            return fetchResponse({ id: "reader-1", email: "reader@example.com", user_metadata: {} });
        }
        if (target.includes("/rest/v1/works?")) {
            return fetchResponse([{
                id: "b1",
                slug: "plumes-brulees",
                type: "roman",
                status: "published"
            }]);
        }
        if (target.includes("/rest/v1/chapters?")) {
            return fetchResponse([{
                id: "chapter-1",
                title: "Poème",
                chapter_order: 1,
                storage_path: "b1/chapter-1.pdf"
            }]);
        }
        if (options.method === "POST" && target.includes("/storage/v1/object/sign/")) {
            return fetchResponse({
                signedURL: "/object/sign/muyambili-pdfs/b1/chapter-1.pdf?token=short-lived"
            });
        }
        if (target.includes("/storage/v1/object/sign/muyambili-pdfs/")) {
            privateStorageUrl = target;
            return new Response(pdfBytes, {
                status: 200,
                headers: { "content-type": "application/pdf", "accept-ranges": "bytes" }
            });
        }
        throw new Error(`Unexpected request: ${target} ${options.method || "GET"}`);
    };

    try {
        const res = responseStub();
        await pdfHandler({
            method: "GET",
            headers: { cookie },
            query: { itemId: "b1", chapter: "0" }
        }, res);

        assert.equal(res.statusCode, 200);
        assert.equal(res.headers["Content-Type"], "application/pdf");
        assert.equal(res.headers["Cache-Control"], "private, no-store");
        assert.equal(res.headers["Accept-Ranges"], "bytes");
        assert.equal(privateStorageUrl, "https://example.supabase.co/storage/v1/object/sign/muyambili-pdfs/b1/chapter-1.pdf?token=short-lived");
        assert.deepEqual(res.body, pdfBytes);
    } finally {
        global.fetch = originalFetch;
    }
});

test("public catalogue returns only published work and chapter fields", async () => {
    const originalFetch = global.fetch;
    global.fetch = async url => {
        const target = String(url);
        if (target.includes("/rest/v1/works?")) {
            assert.match(target, /status=eq\.published/);
            return fetchResponse([{
                id: "b1",
                slug: "plumes-brulees",
                type: "roman",
                title: "Plumes Brûlées",
                author: "Dr DOOM",
                genre: "Poésie",
                cover: "/assets/images/plume.png",
                description: "Une description.",
                status: "published",
                created_at: "2026-01-01T00:00:00.000Z"
            }]);
        }
        if (target.includes("/rest/v1/chapters?")) {
            assert.match(target, /is_published=eq\.true/);
            return fetchResponse([{
                id: "chapter-1",
                work_id: "b1",
                title: "Poème",
                chapter_order: 1,
                storage_path: "b1/chapter-1.pdf"
            }]);
        }
        throw new Error(`Unexpected request: ${target}`);
    };
    try {
        const res = responseStub();
        await worksHandler({ method: "GET", query: {} }, res);
        assert.equal(res.statusCode, 200);
        assert.deepEqual(res.body.works[0], {
            id: "b1",
            slug: "plumes-brulees",
            type: "roman",
            title: "Plumes Brûlées",
            author: "Dr DOOM",
            genre: "Poésie",
            cover: "/assets/images/plume.png",
            description: "Une description.",
            chapters: [{ id: "chapter-1", title: "Poème", order: 1 }]
        });
        assert.equal(JSON.stringify(res.body).includes("storage_path"), false);
    } finally {
        global.fetch = originalFetch;
    }
});

test("catalogue rejects invalid filters before querying Supabase", async () => {
    const originalFetch = global.fetch;
    global.fetch = () => {
        throw new Error("Invalid filters must not query Supabase");
    };
    try {
        const res = responseStub();
        await worksHandler({ method: "GET", query: { type: "unknown" } }, res);
        assert.equal(res.statusCode, 400);
    } finally {
        global.fetch = originalFetch;
    }
});

test("contact form reports an error when the mail provider rejects delivery", async () => {
    const originalFetch = global.fetch;
    process.env.RESEND_API_KEY = "test-resend-key";
    process.env.CONTACT_FROM = "MUYAMBILI <verified@example.com>";
    global.fetch = async url => {
        if (String(url).includes("consume_rate_limit")) return fetchResponse(true);
        return fetchResponse({ error: "sender not verified" }, 401);
    };
    try {
        const res = responseStub();
        await contactHandler({
            method: "POST",
            headers: { origin: "https://muyambili.test", host: "muyambili.test", "x-forwarded-for": "192.0.2.2" },
            body: {
                name: "Lecteur",
                email: "reader@example.com",
                message: "Bonjour, voici une demande valide.",
                website: ""
            }
        }, res);

        assert.equal(res.statusCode, 502);
        assert.equal(res.body.error, "Le message n'a pas pu être envoyé.");
    } finally {
        global.fetch = originalFetch;
        delete process.env.RESEND_API_KEY;
        delete process.env.CONTACT_FROM;
    }
});

test("session cookie is readable only as a server-side HttpOnly cookie", () => {
    const res = responseStub();
    setSessionCookie(res, { access_token: "private-access", refresh_token: "private-refresh" });
    assert.match(res.headers["Set-Cookie"], /HttpOnly/);
    assert.match(res.headers["Set-Cookie"], /SameSite=Lax/);
    assert.equal(res.headers["Set-Cookie"].includes("Secure"), false);
});

test("production session cookies use Secure and the __Host prefix", () => {
    const previousNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
        const res = responseStub();
        setSessionCookie(res, { access_token: "private-access", refresh_token: "private-refresh" });
        assert.match(res.headers["Set-Cookie"], /^__Host-muyambili_session=/);
        assert.match(res.headers["Set-Cookie"], /; Secure/);
        assert.match(res.headers["Set-Cookie"], /HttpOnly/);
    } finally {
        process.env.NODE_ENV = previousNodeEnv;
    }
});
