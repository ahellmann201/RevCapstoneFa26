import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const rootPath = (relative) => fileURLToPath(new URL(relative, import.meta.url));

export default defineConfig({
    // Relative assets support GitHub Pages project URLs and native builds.
    base: "./",
    root: rootPath("./frontend/"),
    server: {
        host: "0.0.0.0", port: Number(process.env.VITE_PORT || 5173), strictPort: true,
        proxy: {
            "/ciclopes": {
                target: `http://127.0.0.1:${process.env.CICLOPES_PORT || 8001}`,
                rewrite: (path) => path.replace(/^\/ciclopes(?=\/|$)/, ""),
            },
            "/api": {
                target: "http://127.0.0.1:8000",
                rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ""),
            },
        },
    },
    build: {
        outDir: rootPath("./dist/"),
        emptyOutDir: true,
        rollupOptions: {
            input: {
                games: rootPath("./frontend/games.html"),
                gameInfo: rootPath("./frontend/game_info.html"),
                compareBalls: rootPath("./frontend/compare_balls.html"),
                passwordReset: rootPath("./frontend/reset_password.html"),
                home: rootPath("./frontend/index.html"),
                game: rootPath("./frontend/game.html"),
                account: rootPath("./frontend/account_settings.html"),
                schedule: rootPath("./frontend/schedule_event.html"),
                sessions: rootPath("./frontend/sessions.html"),
                events: rootPath("./frontend/events.html"),
                eventArchives: rootPath("./frontend/eventArchives.html"),
                establishments: rootPath("./frontend/establishments.html"),
                ciclops: rootPath("./frontend/ciclops.html"),
                posePreview: rootPath("./frontend/pose-test.html"),
                onnxDemo: rootPath("./frontend/onnx-demo.html"),
                smartDot: rootPath("./frontend/smart_dot.html"),
                stats: rootPath("./frontend/stats.html"),
                smartWatch: rootPath("./frontend/smart_watch.html"),
                ballArsenal: rootPath("./frontend/ball_arsenal.html"),
            },
        },
    },
});
