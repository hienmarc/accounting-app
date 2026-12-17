const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const path = require("node:path");
const { test } = require("node:test");
const { handleSquirrelEvent } = require("./squirrel-events.cjs");

for (const [event, action] of [
  ["--squirrel-install", "--createShortcut"],
  ["--squirrel-updated", "--createShortcut"],
  ["--squirrel-uninstall", "--removeShortcut"],
]) {
  test(`${event} updates shortcuts before quitting`, () => {
    const child = new EventEmitter();
    const execPath = path.join("root", "Compta", "app-0.5.0", "Compta.exe");
    let quit = false;
    const handled = handleSquirrelEvent({
      argv: [execPath, event],
      execPath,
      platform: "win32",
      quit: () => (quit = true),
      run: (command, args) => {
        assert.equal(command, path.join("root", "Compta", "Update.exe"));
        assert.deepEqual(args, [action, "Compta.exe"]);
        return child;
      },
    });
    assert.equal(handled, true);
    assert.equal(quit, false);
    child.emit("exit", 0);
    assert.equal(quit, true);
  });
}

test("first run starts the application normally", () => {
  assert.equal(
    handleSquirrelEvent({
      argv: ["Compta.exe", "--squirrel-firstrun"],
      platform: "win32",
    }),
    false,
  );
});

test("obsolete versions exit immediately", () => {
  let quit = false;
  assert.equal(
    handleSquirrelEvent({
      argv: ["Compta.exe", "--squirrel-obsolete"],
      platform: "win32",
      quit: () => (quit = true),
    }),
    true,
  );
  assert.equal(quit, true);
});
