# CI deploy role (GitHub Actions OIDC)

The `deploy` job in `.github/workflows/ci.yml` authenticates to AWS with short-lived OIDC credentials,
so no long-lived access keys are stored in GitHub. The role can only be assumed by a workflow run on
the configured branch (default `master`) of this repository. Pull requests, other branches and forks cannot assume it.

## One-off setup

1. Make sure the target account and region are CDK-bootstrapped (`cdk bootstrap`).
2. Deploy the role (uses your own AWS credentials, run once by hand):

   ```bash
   aws cloudformation deploy \
     --template-file ci-role/oidc-role.yml \
     --stack-name sample-genai-chatbot-ci-role \
     --capabilities CAPABILITY_NAMED_IAM \
     --region ap-southeast-2 \
     --parameter-overrides \
       GitHubOwner=<your-github-user-or-org> \
       GitHubRepo=<repo-name> \
       StackName=<value of the STACK_NAME repo variable> \
       StackNameLower=<same, in lower case>
   ```

   If the account already has a `token.actions.githubusercontent.com` OIDC provider, add
   `CreateOidcProvider=false ExistingOidcProviderArn=<arn>`. An account can only have one.

3. Copy the `DeployRoleArn` stack output into a GitHub **repository variable** named `AWS_DEPLOY_ROLE_ARN`
   (Settings, Secrets and variables, Actions, Variables). It is not a secret.
4. Merge to `master`. The deploy job will use OIDC when `AWS_DEPLOY_ROLE_ARN` is set.
5. Once a deploy has succeeded via OIDC, delete the "legacy access keys" step from `ci.yml`
   and delete the `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` secrets (and deactivate that IAM key).

## Notes

- The role's own permissions are small: assume the CDK bootstrap roles (which hold the real deploy
  permissions), read the stack outputs and frontend config parameter, sync the website bucket, and create
  CloudFront invalidations. It is not an admin role.
- CloudFront distribution IDs are generated, so `cloudfront:CreateInvalidation` is scoped to
  distributions in the account rather than a single one.
- Review before relying on it: this template has not been deployed or validated against a real account yet.

## Forks

A fork needs its own role in its own account, with `GitHubOwner`/`GitHubRepo` set to the fork, and its own
`AWS_DEPLOY_ROLE_ARN` and `STACK_NAME` repository variables. Nothing here gives a fork access to the original account.
