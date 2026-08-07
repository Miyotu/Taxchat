# Security Policy

## Supported versions

Security fixes are applied to the latest version on the `main` branch. Older
releases are not guaranteed to receive security updates.

## Reporting a vulnerability

Please do not disclose security vulnerabilities in public issues, discussions,
pull requests, or chat channels.

If GitHub's private vulnerability reporting feature is available:

1. Open the repository's **Security** tab.
2. Select **Advisories**.
3. Select **Report a vulnerability**.
4. Include the affected component and version, reproduction steps, potential
   impact, and any suggested remediation.

If **Report a vulnerability** is unavailable (for example, while the repository
is private), contact the repository owner privately through the contact methods
listed on the [Miyotu GitHub profile](https://github.com/Miyotu). Do not include
exploit details in a public issue.

Reports are normally acknowledged within 72 hours. We will investigate,
coordinate a fix, and agree on a responsible disclosure timeline with the
reporter. Please allow a reasonable remediation period before publishing
details.

## Scope

Reports involving the following components are welcome:

- Authentication, sessions, account recovery, and authorization
- Message encryption and sensitive-data exposure
- API, Socket.IO, WebRTC, and file-upload security
- Desktop, browser, and mobile clients
- Administrative controls and privilege escalation

Reports about social engineering, denial of service requiring excessive
traffic, or unsupported third-party services may be closed as out of scope.

## Safe harbor

Good-faith research that avoids privacy violations, data destruction, service
disruption, and access beyond what is necessary to demonstrate the issue will
not result in legal action from the project maintainers.
