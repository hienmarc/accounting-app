const hasAppleSigning = Boolean(process.env.APPLE_SIGNING_IDENTITY);
const hasAppleNotarization =
  hasAppleSigning &&
  Boolean(
    process.env.APPLE_ID &&
    process.env.APPLE_APP_SPECIFIC_PASSWORD &&
    process.env.APPLE_TEAM_ID,
  );

module.exports = {
  appId: "ca.compta.app",
  productName: "Compta",
  icon: "electron/compta.png",
  asar: true,
  directories: {
    output: "out",
  },
  extraResources: [
    {
      from: "backend-dist/compta-api",
      to: "compta-api",
    },
  ],
  win: {
    target: "nsis",
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
  },
  mac: {
    icon: "electron/compta-mac.png",
    target: "zip",
    ...(hasAppleSigning
      ? { identity: process.env.APPLE_SIGNING_IDENTITY }
      : {}),
  },
  ...(hasAppleNotarization ? { afterSign: "electron/notarize.cjs" } : {}),
  publish: {
    provider: "github",
    owner: "hienmarc",
    repo: "accounting-app",
    releaseType: "release",
  },
};
