import { copyFileSync, existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const PROJECT_ROOT = resolve(fileURLToPath(new URL("../", import.meta.url)));
const CICLOPES_ROOT = resolve(PROJECT_ROOT, "Ciclopes-API");
const CICLOPES_ENV_PATH = resolve(CICLOPES_ROOT, ".env");
const CICLOPES_ENV_EXAMPLE_PATH = resolve(CICLOPES_ROOT, ".env.example");
const IS_WINDOWS = process.platform === "win32";
const NPM_COMMAND = IS_WINDOWS ? "npm.cmd" : "npm";

function run(command, args, options = {}) {
    const workingDirectory = options.cwd ?? PROJECT_ROOT;
    const childEnvironment = options.env ?? process.env;
    const useShell = IS_WINDOWS && command.toLowerCase().endsWith(".cmd");

    console.log(`\n> ${command} ${args.join(" ")}`);
    const result = spawnSync(command, args, {
        cwd: workingDirectory,
        env: childEnvironment,
        stdio: "inherit",
        shell: useShell,
    });

    if (result.error) {
        throw new Error(result.error.message);
    }
    if (result.status !== 0) {
        throw new Error(`Command failed with exit code ${result.status ?? "unknown"}.`);
    }
}

function getVirtualEnvironmentPython(environmentName) {
    const pythonDirectory = IS_WINDOWS ? "Scripts" : "bin";
    const pythonFile = IS_WINDOWS ? "python.exe" : "python";
    return resolve(CICLOPES_ROOT, environmentName, pythonDirectory, pythonFile);
}

function readPythonVersion(candidate) {
    const result = spawnSync(candidate.command, [
        ...candidate.args,
        "-c",
        "import sys; print('%d.%d' % sys.version_info[:2])",
    ], {
        cwd: CICLOPES_ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
    });

    if (result.status !== 0) return null;

    const [major, minor] = (result.stdout ?? "").trim().split(".").map(Number);
    if (!Number.isInteger(major) || !Number.isInteger(minor)) return null;
    return { major, minor };
}

function supportsCiclopes(candidate) {
    const version = readPythonVersion(candidate);
    if (!version) return false;
    return version.major > 3 || (version.major === 3 && version.minor >= 10);
}

function findSystemPython() {
    const candidates = IS_WINDOWS
        ? [
            { command: "py", args: ["-3.11"] },
            { command: "py", args: ["-3"] },
            { command: "python", args: [] },
        ]
        : [
            { command: "python3.11", args: [] },
            { command: "python3.12", args: [] },
            { command: "python3.10", args: [] },
            { command: "python3", args: [] },
            { command: "python", args: [] },
        ];

    return candidates.find(supportsCiclopes) ?? null;
}

function selectCiclopesPython() {
    const configuredPython = process.env.CICLOPES_PYTHON;
    if (configuredPython) {
        const candidate = { command: configuredPython, args: [] };
        if (!supportsCiclopes(candidate)) {
            throw new Error("CICLOPES_PYTHON must point to Python 3.10 or newer.");
        }
        return candidate;
    }

    const existingEnvironments = [".venv", ".venv-api"];
    for (const environmentName of existingEnvironments) {
        const pythonPath = getVirtualEnvironmentPython(environmentName);
        if (!existsSync(pythonPath)) continue;

        const candidate = { command: pythonPath, args: [] };
        if (supportsCiclopes(candidate)) return candidate;
    }

    const systemPython = findSystemPython();
    if (!systemPython) {
        throw new Error(
            "Ciclopes needs Python 3.10 or newer. Install Python 3.11 and run setup:dev:all again.",
        );
    }

    const environmentNames = [".venv", ".venv-api"];
    const environmentName = environmentNames.find((name) =>
        !existsSync(resolve(CICLOPES_ROOT, name))
    );
    if (!environmentName) {
        throw new Error(
            "Ciclopes-API/.venv and .venv-api exist but neither is compatible. Set CICLOPES_PYTHON to a Python 3.10 or newer environment.",
        );
    }

    run(
        systemPython.command,
        [...systemPython.args, "-m", "venv", environmentName],
        { cwd: CICLOPES_ROOT },
    );

    return {
        command: getVirtualEnvironmentPython(environmentName),
        args: [],
    };
}

function ensureCiclopesEnvironmentFile() {
    if (existsSync(CICLOPES_ENV_PATH)) return;
    if (!existsSync(CICLOPES_ENV_EXAMPLE_PATH)) {
        throw new Error("Ciclopes-API/.env.example is missing.");
    }

    copyFileSync(CICLOPES_ENV_EXAMPLE_PATH, CICLOPES_ENV_PATH);
    console.log("Created Ciclopes-API/.env from its example without overwriting existing settings.");
}

function readEnvironmentValue(filePath, key) {
    const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
    const matchingLine = lines.find((line) => line.trim().startsWith(`${key}=`));
    if (!matchingLine) return "";
    return matchingLine.slice(matchingLine.indexOf("=") + 1).trim().replace(/^['"]|['"]$/g, "");
}

function hasRemoteCiclopesCredentials() {
    const username = readEnvironmentValue(CICLOPES_ENV_PATH, "API_USERNAME");
    const password = readEnvironmentValue(CICLOPES_ENV_PATH, "API_PASSWORD");
    const placeholders = new Set(["", "your_username", "your_password"]);
    return !placeholders.has(username) && !placeholders.has(password);
}

function validateCiclopesImports(python) {
    const importCommand =
        "import sys; sys.path[:0] = ['core', '.']; from core.InferenceEngine.InferenceEngine import InferenceEngine";
    run(python.command, [...python.args, "-c", importCommand], { cwd: CICLOPES_ROOT });
}

function setupCiclopesPython() {
    const python = selectCiclopesPython();
    const requirementsFile = process.platform === "darwin"
        ? "requirements-macos.txt"
        : "requirements.txt";

    run(python.command, [...python.args, "-m", "pip", "install", "--upgrade", "pip"], {
        cwd: CICLOPES_ROOT,
    });
    run(python.command, [
        ...python.args,
        "-m",
        "pip",
        "install",
        "-r",
        requirementsFile,
    ], { cwd: CICLOPES_ROOT });

    validateCiclopesImports(python);
}

function setupTestDatabase() {
    if (!existsSync(resolve(PROJECT_ROOT, ".env.test"))) {
        throw new Error(".env.test is required to initialize the local SQLite test database.");
    }
    run(NPM_COMMAND, ["run", "db:test:init"]);
}

try {
    console.log("Preparing the RevCapstone frontend, API, test database, and Ciclopes service.\n");
    run(process.execPath, [
        resolve(PROJECT_ROOT, "scripts", "setup.mjs"),
        "--sqlite-only",
    ]);
    ensureCiclopesEnvironmentFile();
    setupCiclopesPython();
    setupTestDatabase();

    console.log("\nSetup complete. Start the environment with `npm run dev:all`.");
    if (!hasRemoteCiclopesCredentials()) {
        console.log(
            "Ciclopes can start with local mock data. Remote video fetch/upload features also require API_USERNAME and API_PASSWORD in Ciclopes-API/.env.",
        );
    }
} catch (error) {
    console.error(`\nFull development setup failed: ${error.message}`);
    process.exit(1);
}
