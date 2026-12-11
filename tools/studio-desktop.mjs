// npm run studio:desktop: a start-menu entry for the Gold-Bug Studio (Linux).
//
//   npm run studio:desktop             install ~/.local/share/applications/goldbug-studio.desktop
//   npm run studio:desktop -- --remove remove it again
//   npm run studio:desktop -- --print  only print what would be written
//
// The entry opens a terminal in this repository and runs `npm run studio`
// (the terminal shows the log; closing it stops the studio). The path of the
// repository is written only into that file in your home directory, never
// into the repository.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const ROOT = resolve(import.meta.dirname, "..");
const dir = join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "applications");
const file = join(dir, "goldbug-studio.desktop");

/** Desktop Entry spec: string values may not contain control characters. */
export function desktopEntry(root) {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what this refuses
  if (/[\0-\x1f\x7f]/.test(root)) throw new Error("the repository path contains control characters");
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Version=1.5",
    "Name=Gold-Bug Studio",
    "Comment=Write and publish timurmanjosov.com",
    `Path=${root}`,
    "Exec=npm run studio",
    "Terminal=true",
    `Icon=${join(root, "public", "favicon.svg")}`,
    "Categories=Office;TextEditor;",
    "",
  ].join("\n");
}

if (process.argv[1] === import.meta.filename) {
  const { values } = parseArgs({
    options: { remove: { type: "boolean", default: false }, print: { type: "boolean", default: false } },
    strict: true,
  });
  if (process.platform !== "linux") {
    console.error("The desktop entry is for Linux. Elsewhere start the studio with `npm run studio`.");
    process.exit(2);
  }
  if (values.remove) {
    rmSync(file, { force: true });
    console.log(`removed ${file}`);
  } else if (values.print) {
    process.stdout.write(desktopEntry(ROOT));
  } else {
    mkdirSync(dir, { recursive: true });
    writeFileSync(file, desktopEntry(ROOT), { mode: 0o644 });
    console.log(`${existsSync(file) ? "installed" : "could not write"} ${file}`);
    console.log("It appears in the application menu as “Gold-Bug Studio”.");
  }
}
