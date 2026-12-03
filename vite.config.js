const fs = require("node:fs");
const path = require("node:path");
const { defineConfig } = require("vite");

module.exports = defineConfig({
    plugins: [{
        name: "copy-public-images",
        closeBundle() {
            const source = path.resolve(__dirname, "assets/images");
            const destination = path.resolve(__dirname, "dist/assets/images");
            fs.mkdirSync(destination, { recursive: true });
            for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
                if (!entry.isFile() || /\.pdf$/i.test(entry.name)) continue;
                fs.copyFileSync(path.join(source, entry.name), path.join(destination, entry.name));
            }
        }
    }],
    build: { outDir: "dist" }
});
