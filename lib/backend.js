const SESSION_MAX_AGE = 60 * 60 * 24 * 30;

function sessionCookieName() {
    return process.env.NODE_ENV === "production" ? "__Host-muyambili_session" : "muyambili_session";
}

function config() {
    const url = process.env.SUPABASE_URL;
    const anonKey = process.env.SUPABASE_ANON_KEY;
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!url || !anonKey || !serviceKey) {
        throw new Error("Le service d'authentification n'est pas configuré.");
    }

    return { url: url.replace(/\/$/, ""), anonKey, serviceKey };
}

function respond(res, status, body) {
    res.setHeader("Cache-Control", "no-store");
    res.status(status).json(body);
}

function method(req, res, allowed) {
    if (allowed.includes(req.method)) return true;
    res.setHeader("Allow", allowed.join(", "));
    respond(res, 405, { error: "Méthode non autorisée." });
    return false;
}

function requireSameOrigin(req, res) {
    const origin = req.headers.origin;
    const host = req.headers["x-forwarded-host"] || req.headers.host;
    let originHost = "";
    try {
        originHost = new URL(origin).host;
    } catch {
        originHost = "";
    }
    if (!originHost || !host || originHost !== host) {
        respond(res, 403, { error: "Origine de requête invalide." });
        return false;
    }
    return true;
}

function setSessionCookie(res, session) {
    const value = Buffer.from(JSON.stringify({
        access_token: session.access_token,
        refresh_token: session.refresh_token
    })).toString("base64url");
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${sessionCookieName()}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE}${secure}`);
}

function clearSessionCookie(res) {
    const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
    res.setHeader("Set-Cookie", `${sessionCookieName()}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`);
}

function readCookie(req) {
    const entry = (req.headers.cookie || "").split(";").map(value => value.trim())
        .find(value => value.startsWith(`${sessionCookieName()}=`));
    if (!entry) return null;
    try {
        const cookieName = sessionCookieName();
        const session = JSON.parse(Buffer.from(entry.slice(cookieName.length + 1), "base64url").toString());
        return typeof session.access_token === "string" && typeof session.refresh_token === "string"
            ? session
            : null;
    } catch {
        return null;
    }
}

async function authRequest(path, body, token, methodOverride) {
    const { url, anonKey } = config();
    const response = await fetch(`${url}/auth/v1/${path}`, {
        method: methodOverride || (body ? "POST" : "GET"),
        headers: {
            apikey: anonKey,
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
    });
    const result = await response.json().catch(() => ({}));
    return { response, result };
}

async function authenticatedUser(req, res) {
    const session = readCookie(req);
    if (!session) return null;

    let { response, result } = await authRequest("user", null, session.access_token);
    if (response.ok && result.id) return { user: result, session };

    const refreshed = await authRequest("token?grant_type=refresh_token", {
        refresh_token: session.refresh_token
    });
    if (!refreshed.response.ok || !refreshed.result.access_token) {
        clearSessionCookie(res);
        return null;
    }
    setSessionCookie(res, refreshed.result);
    return { user: refreshed.result.user, session: refreshed.result };
}

async function serviceRequest(path, options = {}) {
    const { url, serviceKey } = config();
    const response = await fetch(`${url}${path}`, {
        ...options,
        headers: {
            apikey: serviceKey,
            Authorization: `Bearer ${serviceKey}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });
    const text = await response.text();
    let body = null;
    if (text) {
        try {
            body = JSON.parse(text);
        } catch {
            body = text;
        }
    }
    if (!response.ok) {
        const error = new Error("Échec du service de données.");
        error.status = response.status;
        error.details = body;
        throw error;
    }
    return body;
}

async function rateLimit(req, res, scope, identity, limit, seconds) {
    const { createHash } = require("node:crypto");
    const pepper = process.env.RATE_LIMIT_SECRET;
    if (!pepper) throw new Error("La limitation de débit n'est pas configurée.");
    const ip = req.headers["x-forwarded-for"]?.split(",")[0]?.trim() || "unknown";
    const key = createHash("sha256").update(`${pepper}:${scope}:${ip}:${identity}`).digest("hex");
    const allowed = await serviceRequest("/rest/v1/rpc/consume_rate_limit", {
        method: "POST",
        body: JSON.stringify({
            p_key: key,
            p_limit: limit,
            p_window_seconds: seconds
        })
    });
    if (allowed === true) return true;
    res.setHeader("Retry-After", String(seconds));
    respond(res, 429, { error: "Trop de tentatives. Veuillez réessayer plus tard." });
    return false;
}

function validEmail(value) {
    return typeof value === "string" && value.length <= 254 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validUserName(value) {
    return typeof value === "string" && value.trim().length >= 2 &&
        value.trim().length <= 40 && /^[\p{L}\p{N} _.-]+$/u.test(value.trim());
}

function validPassword(value) {
    return typeof value === "string" && value.length >= 12 && value.length <= 128;
}

function numericValue(value) {
    if (typeof value !== "number" && (typeof value !== "string" || value.trim() === "")) return null;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

module.exports = {
    authRequest,
    authenticatedUser,
    clearSessionCookie,
    config,
    method,
    numericValue,
    rateLimit,
    readCookie,
    requireSameOrigin,
    respond,
    serviceRequest,
    setSessionCookie,
    validEmail,
    validPassword,
    validUserName
};
