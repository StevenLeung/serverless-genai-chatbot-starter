# CI deploy role (GitHub Actions OIDC)

The `deploy` job in `.github/workflows/ci.yml` authenticates to AWS with short-lived OIDC credentials,
so no long-lived access keys are stored in GitHub. The role can only be assumed by a workflow run on
the configured branch (default `master`) of this repository, identified by the repository's numeric IDs.
Pull requests, other branches, forks, and a deleted and re-created repository with the same name cannot assume it.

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
       GitHubOwnerId=<numeric owner id> \
       GitHubRepo=<repo-name> \
       GitHubRepoId=<numeric repo id> \
       StackName=<value of the STACK_NAME repo variable> \
       StackNameLower=<same, in lower case>
   ```

   If the account already has a `token.actions.githubusercontent.com` OIDC provider, add
   `CreateOidcProvider=false ExistingOidcProviderArn=<arn>`. An account can only have one.

   Get the two IDs with `gh api repos/<owner>/<repo> --jq '{owner: .owner.id, repo: .id}'`.

   The template matches the **immutable subject** format that newer GitHub repositories send in their OIDC token:
   `repo:<owner>@<owner id>/<repo>@<repo id>:ref:refs/heads/<branch>`. Matching on the IDs also stops a deleted and
   re-created repository with the same name from assuming the role. Check which format your repository uses:

   ```bash
   gh api repos/<owner>/<repo>/actions/oidc/customization/sub --jq .use_immutable_subject
   ```

   If that prints `false`, the repository still sends the older `repo:<owner>/<repo>:ref:...` subject and the
   `sub` condition in `oidc-role.yml` needs to be changed to match.

3. In GitHub (Settings, Secrets and variables, Actions), set:
   - a **secret** `AWS_ACCOUNT_ID` with the 12-digit account ID, and
   - **variables** `STACK_NAME` (the same value you gave the template) and `DEPLOY_ENABLED` set to `true`.

   The workflow builds the role ARN as `arn:aws:iam::<AWS_ACCOUNT_ID>:role/<STACK_NAME>-github-deploy`, which is the
   name this template gives the role. The account ID is a secret so that GitHub masks it everywhere in the job logs,
   including the step header that echoes inputs and the stack ARNs the CDK prints. Logs are public on a public
   repository, and a variable is never masked. You can set the secret without it appearing anywhere:
   `printf '%s' "$(aws sts get-caller-identity --query Account --output text)" | gh secret set AWS_ACCOUNT_ID`.
4. Merge to `master`. The deploy job only runs when `DEPLOY_ENABLED` is `true`, so until step 3 is done the job is
   skipped (not failed). If it is enabled but the secret is missing, the "Check deploy settings" step fails with a
   clear message. No AWS access keys are used or needed.

## Notes

- The role's own permissions are small: assume the CDK bootstrap roles (which hold the real deploy
  permissions), read the stack outputs and frontend config parameter, sync the website bucket, and create
  CloudFront invalidations.
- **The effective power is broader than that policy suggests.** CDK's deploy role hands the work to the
  bootstrap CloudFormation execution role, which has `AdministratorAccess` by default. Whatever code reaches
  `master` therefore deploys with broad access to the account. Protect `master` (branch ruleset, required review,
  limited write access). To narrow it, bootstrap with your own policy:
  `cdk bootstrap --cloudformation-execution-policies <policy arn>`.
- **Install order protects the credentials from install scripts, not from run-time code.** The deploy job installs
  dependencies before it configures the AWS credentials, and uses `npm ci --ignore-scripts`, so no install script runs
  with the credentials in its environment. (In our lockfiles only `esbuild`'s postinstall and the macOS-only `fsevents`
  have one; the frontend output is byte-identical without them.) The CDK CLI and the frontend build still execute
  third-party code while the credentials are present, so a compromised dependency could still use them. That is why the
  roles above should stay as narrow as practical. If a future dependency genuinely needs an install script, run it in the
  credential-free `build` job, not in `deploy`.
- CloudFront distribution IDs are generated, so `cloudfront:CreateInvalidation` is scoped to
  distributions in the account rather than a single one.
- The role's permissions were checked with the IAM policy simulator: the CDK deploy, file-publishing and lookup
  roles, the stack and SSM reads, the website bucket sync and the CloudFront invalidation are allowed, while the
  CDK execution role, other stacks and unrelated roles are denied.

## Troubleshooting

**`Could not assume role with OIDC: Not authorized to perform sts:AssumeRoleWithWebIdentity`**
AWS received a valid token but its claims did not match the role's trust policy. Compare what GitHub sent with what
the role trusts. CloudTrail records the subject AWS saw, in the `userIdentity.userName` field of the failed
`AssumeRoleWithWebIdentity` event (in the region the workflow uses):

```bash
aws cloudtrail lookup-events --region <region> \
  --lookup-attributes AttributeKey=EventName,AttributeValue=AssumeRoleWithWebIdentity \
  --max-items 5 --query 'Events[].CloudTrailEvent' --output text | grep -o '"userName":"[^"]*"'
```

The most common cause is a mismatch between the `sub` the repository sends (see the immutable-subject note in
step 2) and the `sub` in the role's trust policy. Others: the workflow ran on a branch other than `GitHubBranch`,
the deploy job is missing `permissions: id-token: write`, or the role was created in a different account or
region from the one the workflow targets.

## Forks

A fork needs its own role in its own account, with `GitHubOwner`/`GitHubOwnerId` and `GitHubRepo`/`GitHubRepoId` set
to the fork (a fork has its own repository ID, so the original's role will never trust it), and its own
`AWS_ACCOUNT_ID` secret and `STACK_NAME` and `DEPLOY_ENABLED` variables. Nothing here gives a fork access to the original account.
