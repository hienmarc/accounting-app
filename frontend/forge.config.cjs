const path = require("node:path");

const hasAppleSigning =
  process.platform === "darwin" && Boolean(process.env.APPLE_SIGNING_IDENTITY);
const hasAppleNotarization =
  hasAppleSigning &&
  Boolean(
    process.env.APPLE_ID &&
    process.env.APPLE_APP_SPECIFIC_PASSWORD &&
    process.env.APPLE_TEAM_ID,
  );

module.exports = {
  packagerConfig: {
    asar: true,
    appBundleId: "ca.comptoir.app",
    executableName: "Comptoir",
    extraResource: [
      path.join(__dirname, "dist"),
      path.join(__dirname, "backend-dist", "comptoir-api"),
    ],
    ...(hasAppleSigning
      ? { osxSign: { identity: process.env.APPLE_SIGNING_IDENTITY } }
      : {}),
    ...(hasAppleNotarization
      ? {
          osxNotarize: {
            appleId: process.env.APPLE_ID,
            appleIdPassword: process.env.APPLE_APP_SPECIFIC_PASSWORD,
            teamId: process.env.APPLE_TEAM_ID,
          },
        }
      : {}),
  },
  makers: [
    {
      name: "@electron-forge/maker-squirrel",
      config: {
        name: "Comptoir",
        authors: "Comptoir",
        description: "Application locale de tenue de livres.",
      },
    },
    {
      name: "@electron-forge/maker-zip",
      platforms: ["darwin"],
    },
  ],
  publishers: [
    {
      name: "@electron-forge/publisher-github",
      config: {
        repository: { owner: "hienmarc", name: "accounting-app" },
        draft: false,
        prerelease: false,
      },
    },
  ],
};
