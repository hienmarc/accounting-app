const { spawn } = require("node:child_process");
const path = require("node:path");

function handleSquirrelEvent({
  argv,
  execPath,
  quit,
  platform = process.platform,
  run = spawn,
}) {
  if (platform !== "win32") return false;

  const event = argv[1];
  const action = {
    "--squirrel-install": "--createShortcut",
    "--squirrel-updated": "--createShortcut",
    "--squirrel-uninstall": "--removeShortcut",
  }[event];

  if (action) {
    const updateExe = path.join(
      path.dirname(path.dirname(execPath)),
      "Update.exe",
    );
    const child = run(updateExe, [action, path.basename(execPath)], {
      detached: true,
      stdio: "ignore",
    });
    child.once("error", quit);
    child.once("exit", quit);
    return true;
  }

  if (event === "--squirrel-obsolete") {
    quit();
    return true;
  }

  return false;
}

module.exports = { handleSquirrelEvent };
