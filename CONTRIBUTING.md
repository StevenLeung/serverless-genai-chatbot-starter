# Contributing

Thanks for your interest. This repository is a **reference implementation** of a serverless generative AI chatbot on
AWS, maintained by one person. It is meant to be read, forked and adapted.

## Pull requests are closed to outside contributors

Pull requests can only be opened by the maintainer. That is a deliberate setting, not an oversight. Merging to `master`
runs a pipeline that deploys to a real AWS account, so every change is reviewed by the maintainer, and a single maintainer
cannot responsibly review a stream of outside changes.

You are very welcome to:
- **Fork the repository and change it freely.** It is MIT licensed, see [LICENSE](LICENSE).
- **Open an issue** with a bug report or a suggestion. If an idea is worth adding, the maintainer will make the change.
- **Share your improvements in your fork.** Nothing needs to come back here.

## Opening an issue

Use one of the issue forms. Please:
- read the "Security" and "Possible Enhancements" sections of the [readme](readme.md) first, since known limitations are
  listed there;
- keep it to one topic per issue;
- say what you expected, what happened, and how to reproduce it;
- **remove secrets, tokens and AWS account IDs** from anything you paste (logs, stack outputs, ARNs).

Responses are best effort, so there is no guaranteed turnaround.

## Security problems

Do not open a public issue for a suspected vulnerability. Report it privately, see [SECURITY.md](SECURITY.md).

## Trying it in your own AWS account

The readme explains the setup. In short, you deploy the CDK stack to an account you own, and you are responsible for the
cost and the security of what you deploy. The CI deploy role is created once from `ci-role/` and trusts only a single
repository and branch, so a fork needs its own role (see [ci-role/README.md](ci-role/README.md)).

## Conduct

Everyone taking part is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).
