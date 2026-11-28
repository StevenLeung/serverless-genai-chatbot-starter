# Security policy

## Scope

This repository is a **reference implementation** of a serverless generative AI chatbot on AWS (Cognito, API
Gateway WebSocket, Lambda, Amazon Bedrock, DynamoDB, S3 and CloudFront, defined with AWS CDK). It is a starting
point to read, fork and adapt, not a supported product. If you deploy it, you are responsible for reviewing it,
hardening it and operating it in your own AWS account.

The readme lists known limitations. Please read them before reporting something that is already documented.

## Reporting a vulnerability

Please report suspected vulnerabilities **privately**, not in a public issue or pull request.

Use GitHub's private vulnerability reporting:
[Report a vulnerability](https://github.com/StevenLeung/serverless-genai-chatbot-starter/security/advisories/new)
(Security tab, then "Report a vulnerability").

Helpful details:
- what you found and where (file, line or resource);
- how to reproduce it, or a proof of concept;
- the impact you expect, for example credential exposure, privilege escalation, cost abuse or data exposure.

## What to expect

This project has a single maintainer, so responses are best effort. I aim to acknowledge a report within about
seven days and to keep you updated. Fixes are made on a private branch where that is useful, and I will credit you
in the advisory if you would like that. Please allow a reasonable period (around 90 days) for a fix before any
public disclosure. There is no bug bounty.

## Out of scope

- Findings that only apply to a deployment you modified, or to AWS accounts and settings outside this repository.
- Advisories in development-only dependencies that are not reachable from the deployed code. Automated dependency
  updates already track these.
- Missing hardening that the readme already lists as a known limitation.
- Social engineering, physical attacks, and denial of service by sheer traffic volume.

## Never include secrets

Do not post real credentials, tokens or account identifiers in a report, issue or pull request. If you find one in
this repository's history, report it privately using the link above.
