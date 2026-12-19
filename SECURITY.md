# Security Policy

## Reporting a Vulnerability

R&D QueenPin is an open-source project maintained by Photon Fusion Ltd.

The security of the application and its users is taken seriously. If you discover a potential security vulnerability, please report it responsibly.

**Preferred reporting method:** GitHub Private Vulnerability Reporting.

Please use the **Report a vulnerability** option under the repository's Security tab. This allows you to communicate privately with the maintainer without publicly disclosing the issue.

Alternatively, you can contact:

**Email:** security@photonfusion.io

Please do not report security vulnerabilities through public GitHub issues.

## What to Include

Where possible, please provide:

- A description of the potential vulnerability.
- Steps to reproduce the issue.
- The affected version, as shown on the app's About page, or commit.
- The potential security impact.
- Any suggested mitigation or remediation.

## Supported Versions

Security fixes are published as a new patch release of the latest version, listed on the repository's Releases page. Earlier versions may not receive security updates, so please check that the issue still occurs in the latest release, or on the `main` branch.

## Response and Disclosure

We aim to acknowledge vulnerability reports within three business days.

Following initial assessment, we aim to provide an update within ten business days, including the status of the investigation and potential next steps.

Confirmed vulnerabilities will be addressed according to their severity and potential impact.

We support coordinated vulnerability disclosure and ask researchers to allow reasonable time for investigation and remediation before making vulnerabilities public. A disclosure timeline will be agreed with the reporter where possible, with 90 days serving as a general reference point rather than a guaranteed remediation deadline.

We appreciate responsible security research and the contribution it makes to improving R&D QueenPin.

## Scope

This policy covers security vulnerabilities in the R&D QueenPin application and its maintained source code.

R&D QueenPin is a single-user app that runs on the user's own computer. It listens on `127.0.0.1` only, refuses requests that don't come from that machine, and makes no network requests while running. Reports are especially welcome if they show that:

- another computer, or a website open in the user's browser, can read or change the app's data;
- the running app sends anything off the machine;
- text stored in the app, or an imported or restored file, can run script or reach outside the app;
- a dependency the running app uses (`npm audit --omit=dev`) is exploitable through the app.

These are deliberate, documented limits rather than vulnerabilities:

- there is no login: anyone using the computer account can open the app while it runs;
- the database and its backups are not encrypted at rest;
- running the app on a network address instead of `127.0.0.1`, which isn't supported;
- advisories in development-only tools (`npm run dev`, `drizzle-kit`) that the running app doesn't use.

Issues relating solely to third-party software, individual operating systems, or user-specific deployment environments may fall outside the direct scope of this project. However, relevant findings are welcome and will be assessed where possible.

**Maintained by Photon Fusion Ltd**

https://photonfusion.io
