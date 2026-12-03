const { method, rateLimit, requireSameOrigin, respond, validEmail } = require("../lib/backend");

module.exports = async function handler(req, res) {
    if (!method(req, res, ["POST"]) || !requireSameOrigin(req, res)) return;
    try {
        const { name, email, message, website } = req.body || {};
        if (typeof website === "string" && website.trim()) {
            return respond(res, 400, { error: "Impossible de traiter le formulaire." });
        }
        const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
        if (typeof name !== "string" || name.trim().length < 2 || name.trim().length > 100 ||
            /[\r\n\u0000-\u001f\u007f]/.test(name) ||
            !validEmail(normalizedEmail) || typeof message !== "string" ||
            message.trim().length < 10 || message.trim().length > 5000) {
            return respond(res, 400, { error: "Vérifiez votre nom, votre e-mail et le contenu du message." });
        }
        if (!await rateLimit(req, res, "contact", normalizedEmail, 3, 3600)) return;
        if (!await rateLimit(req, res, "contact-ip", "all", 6, 3600)) return;

        const apiKey = process.env.RESEND_API_KEY;
        const from = process.env.CONTACT_FROM;
        if (!apiKey || !from) throw new Error("RESEND_API_KEY et CONTACT_FROM doivent être configurées.");
        const response = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${apiKey}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                from,
                to: ["contact@muyambili.com"],
                reply_to: normalizedEmail,
                subject: `Message du site MUYAMBILI — ${name.trim()}`,
                text: `Nom : ${name.trim()}\nE-mail : ${normalizedEmail}\n\n${message.trim()}`
            })
        });
        if (!response.ok) {
            console.error("Refus du fournisseur de courriel:", response.status);
            return respond(res, 502, { error: "Le message n'a pas pu être envoyé." });
        }
        respond(res, 200, { message: "Message envoyé avec succès." });
    } catch (error) {
        console.error("Erreur d'envoi du formulaire:", error.message);
        respond(res, 503, { error: "Le formulaire est temporairement indisponible." });
    }
};
