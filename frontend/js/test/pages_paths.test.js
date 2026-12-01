import { readFileSync, readdirSync } from "node:fs";
import { expect, it } from "vitest";

it("keeps page links and static resources inside a GitHub Pages project path", () => {
    const base = "https://ahellmann201.github.io/RevCapstoneFa26/";
    for (const file of readdirSync("frontend").filter(name => name.endsWith(".html"))) {
        const html = readFileSync(`frontend/${file}`, "utf8");
        for (const [, value] of html.matchAll(/(?:href|src)=["']([^"']+)["']/g)) {
            if (/^(?:https?:|data:|#|mailto:)/.test(value)) continue;
            expect(new URL(value, base + file).pathname, `${file}: ${value}`).toMatch(/^\/RevCapstoneFa26\//);
        }
    }
});
