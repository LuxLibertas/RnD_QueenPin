# 0012. No dependency install scripts

Date: 2026-12-17. Status: accepted.

## Context
better-sqlite3 ships ready-built binaries for Windows, macOS and Linux on x64 and Arm64, and its `package.json` says
`"gypfile": false`. npm 11.21 still runs `node-gyp rebuild` on install, which needs Visual Studio's C++ tools on
Windows. A fresh `npm install` or `npm ci` failed on a machine without them, and the README's audience is R&D leads
who aren't programmers.

## Decision
`.npmrc` sets `ignore-scripts=true`. No dependency runs code while installing, so better-sqlite3 loads its bundled
binary. CI installs the same way.

Rejected:
- **Require the C++ build tools.** That's a large install and a confusing failure for the people the app is for.
- **A README note to use `--ignore-scripts`.** It hands the problem to the user, and `npm ci` in CI would still need it.
- **Pinning an older npm.** It's outside the project's control, and it would break again on the next update.

## Consequences
- `npm run`, `npm start` and `npm test` still run the script named. Only automatic `pre` and `post` scripts are
  skipped, and this project has none.
- No package can run code at install time, which narrows the supply-chain risk.
- esbuild's postinstall, which only checks its binary, no longer runs. esbuild finds its platform package without it.
- A future dependency that really needs its install script must be run by hand:
  `npm rebuild <package> --ignore-scripts=false`. Check for one when adding a dependency.
- On a platform with no prebuild, the app fails at start with `better_sqlite3.node`. README Troubleshooting covers it.
