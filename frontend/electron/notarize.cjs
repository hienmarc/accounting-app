const path = require("node:path");
const { notarize } = require("@electron/notarize");

module.exports = async function notarizeMacApp(context) {
  if (context.electronPlatformName !== "darwin") return;

  await notarize({
    appPath: path.join(
      context.appOutDir,
      `${context.packager.appInfo.productFilename}.app`,
    ),
    appleId: process.env.APPLE_ID,
    appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
    teamId: process.env.APPLE_TEAM_ID,
  });
};
