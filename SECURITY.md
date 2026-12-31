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

This policy covers security vulnerabilities in the R&D QueenPin application, the optional MCP extension in `MCP/`, and their maintained source code.

R&D QueenPin is a single-user app that runs on the user's own computer. It listens on `127.0.0.1` only, refuses requests addressed to another name or forwarded from another machine, and makes no network requests while running. Reports are especially welcome if they show that:

- another computer, or a website open in the user's browser, can read or change the app's data;
- the running app sends anything off the machine;
- text stored in the app, or an imported or restored file, can run script or reach outside the app;
- a dependency the running app uses (`npm audit --omit=dev`) is exploitable through the app.

The MCP extension is installed separately. It's started by the user's AI app, works on one database file, and makes no network connections itself. Reports are especially welcome if they show that an AI connected to it can:

- change anything while changes are switched off, or see costs and budgets while finance is switched off;
- make a permanent change without the user's approval while that setting is on;
- change something without it being marked as AI in the history;
- reach any file other than the configured database and its backups and exports.

These are deliberate, documented limits rather than vulnerabilities:

- there is no login: anyone using the computer can open the app while it runs;
- the database and its backups are not encrypted at rest;
- opening the app to a network by changing the code that prevents it;
- what an AI reads through the extension goes to that AI's provider, and an AI app that can open files itself can reach the database without the extension;
- some AI apps can be set to answer approval questions automatically, which the extension can't detect;
- advisories in development-only tools (`npm run dev`, `drizzle-kit`) that the running app doesn't use.

Issues relating solely to third-party software, individual operating systems, or user-specific deployment environments may fall outside the direct scope of this project. However, relevant findings are welcome and will be assessed where possible.

**Maintained by Photon Fusion Ltd**

https://photonfusion.io
