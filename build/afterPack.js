/**
 * electron-builder "afterPack" hook: flips Electron Fuses in the packaged executable.
 * Fuses are switches compiled into the binary; once flipped they cannot be changed by an attacker
 * without re-signing, which closes the common "run my exe as plain Node" and "load my own app code" tricks.
 */
const path = require('path');
const { flipFuses, FuseVersion, FuseV1Options } = require('@electron/fuses');

exports.default = async function afterPack(context) {
  const { electronPlatformName: platform, appOutDir, packager } = context;
  const name = packager.appInfo.productFilename;
  const exe = platform === 'darwin' ? path.join(appOutDir, `${name}.app`, 'Contents', 'MacOS', name)
    : platform === 'win32' ? path.join(appOutDir, `${name}.exe`)
    : path.join(appOutDir, packager.executableName);

  await flipFuses(exe, {
    version: FuseVersion.V1,
    resetAdHocDarwinSignature: platform === 'darwin',          // required on Apple Silicon after editing the binary
    [FuseV1Options.RunAsNode]: false,                          // ELECTRON_RUN_AS_NODE can no longer turn the app into a Node shell
    [FuseV1Options.EnableNodeOptionsEnvironmentVariable]: false, // NODE_OPTIONS can no longer inject code
    [FuseV1Options.EnableNodeCliInspectArguments]: false,      // --inspect / --inspect-brk debugging ports disabled
    [FuseV1Options.EnableEmbeddedAsarIntegrityValidation]: true, // app.asar is hash-checked at start; a modified asar refuses to run
    [FuseV1Options.OnlyLoadAppFromAsar]: true,                 // never load an unpacked "app" folder placed next to the exe
    [FuseV1Options.EnableCookieEncryption]: true,              // cookies/session storage encrypted with the OS keychain
    // Left at default on purpose: GrantFileProtocolExtraPrivileges (the UI is loaded with file://; see README, section on a future app:// protocol).
  });
  console.log(`  • fuses flipped  exe=${path.basename(exe)}`);
};
