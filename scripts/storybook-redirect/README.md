# Retire storybook.skai.trade: a hand-apply card (HQ-1178)

Storybook has one URL: **https://docs.skai.trade/ui/**. The storybook surface
pipeline deploys it there from `deploy-storybook.ps1`, and its deploy role may write
only `s3://skai-trade-docs/ui/*` and invalidate `E7J1XOWEK55NB`
(`infra/cicd/config/surfaces.json`, the `storybook` entry).

`storybook.skai.trade` is the older copy: CloudFront `ET8L6FJV9D86M`, bucket
`skai-storybook`, last deployed 2026-02-01. Its wallet gate lets any wallet in and
`/sb/` is public. `docs/ops/AWS_COST_REVIEW_2026-09-24.md` row 22 records the
distribution as **disabled on 2026-09-25**. The Route53 record and the bucket's 234
objects are still there.

This card turns the old host into a 301 to the new one and empties the bucket.
Nothing in the repo runs it. Casey applies it by hand, with his own credentials,
from the repo root in PowerShell 7.

## Why a redirect, and not a teardown

- **Deleting only the Route53 record is worse than leaving it.** The `*.skai.trade`
  wildcard aliases the main app (`E3EURY09TQIW04`), so `storybook.skai.trade` would
  start serving the trading app, the way `ui.skai.trade` does today.
- **Deleting the distribution while the record exists leaves a dangling alias.**
  The record would point at a CloudFront domain that no longer holds the name.
- **Deleting the bucket frees the name `skai-storybook`** for any AWS account to
  claim. An empty bucket costs nothing.

A CloudFront Function answers every request at the edge, so old links and bookmarks
land on the real Storybook and the origin is never read.

## Steps

### 1. Read the current state

```powershell
aws cloudfront get-distribution --id ET8L6FJV9D86M --output json --query "Distribution.{Status:Status,Enabled:DistributionConfig.Enabled,Aliases:DistributionConfig.Aliases.Items,Functions:DistributionConfig.DefaultCacheBehavior.FunctionAssociations,Lambdas:DistributionConfig.DefaultCacheBehavior.LambdaFunctionAssociations}"
aws route53 list-resource-record-sets --hosted-zone-id Z06749972Q1Q0FGQW1IID --output json --query "ResourceRecordSets[?Name=='storybook.skai.trade.']"
aws s3api get-bucket-versioning --bucket skai-storybook --output json
```

Expected: `Enabled` false, aliases `["storybook.skai.trade"]`, no function or Lambda
associations, one A alias record to a `*.cloudfront.net` name, and versioning off
(an empty `{}` answer means it was never turned on). If the distribution already
has a function association, stop: step 4 replaces the whole list.

### 2. Create the function and test it

```powershell
$etag = (aws cloudfront create-function --name skai-storybook-redirect `
  --function-config "Comment=storybook.skai.trade 301 to docs.skai.trade/ui HQ-1178,Runtime=cloudfront-js-2.0" `
  --function-code fileb://modules/skai-ui/scripts/storybook-redirect/redirect-to-docs-ui.js `
  --output json | ConvertFrom-Json).ETag
$etag
aws cloudfront test-function --name skai-storybook-redirect --if-match $etag --stage DEVELOPMENT `
  --event-object fileb://modules/skai-ui/scripts/storybook-redirect/test-event.json `
  --output json --query "TestResult.{Error:FunctionErrorMessage,Output:FunctionOutput}"
```

The test must show no error, and an output whose response has `statusCode` 301 and
a `location` of `https://docs.skai.trade/ui/`. If it does not, stop here: nothing
live has changed yet.

### 3. Publish it

```powershell
aws cloudfront publish-function --name skai-storybook-redirect --if-match $etag --output json --query "FunctionSummary.FunctionMetadata.Stage"
$fnArn = (aws cloudfront describe-function --name skai-storybook-redirect --stage LIVE --output json | ConvertFrom-Json).FunctionSummary.FunctionMetadata.FunctionARN
$fnArn
```

The stage must read `LIVE`.

### 4. Attach it to the distribution and re-enable it

```powershell
$cfg = aws cloudfront get-distribution-config --id ET8L6FJV9D86M --output json | ConvertFrom-Json
$cfg.DistributionConfig.Enabled = $true
$cfg.DistributionConfig.DefaultCacheBehavior.FunctionAssociations = [pscustomobject]@{
  Quantity = 1
  Items    = @([pscustomobject]@{ FunctionARN = $fnArn; EventType = 'viewer-request' })
}
$cfgFile = Join-Path ([IO.Path]::GetTempPath()) 'ET8L6FJV9D86M-config.json'
$cfg.DistributionConfig | ConvertTo-Json -Depth 32 | Set-Content -Path $cfgFile -Encoding utf8NoBOM
aws cloudfront update-distribution --id ET8L6FJV9D86M --if-match $cfg.ETag `
  --distribution-config "file://$cfgFile" --output json --query "Distribution.Status"
aws cloudfront wait distribution-deployed --id ET8L6FJV9D86M
Remove-Item $cfgFile
```

`update-distribution` answers `InProgress`; the wait returns when it is `Deployed`
(usually a few minutes).

### 5. Check the redirect

```powershell
curl.exe -sI https://storybook.skai.trade/
curl.exe -sI https://storybook.skai.trade/sb/index.html
curl.exe -sI https://docs.skai.trade/ui/
```

The first two must answer `301` with `location: https://docs.skai.trade/ui/`. The
third must answer `200`; if it does not, the new host is the problem, and the
redirect should be backed out (step 7) until it is fixed.

### 6. Empty the old bucket, and keep it

```powershell
aws s3 rm s3://skai-storybook --recursive --only-show-errors
aws s3api list-objects-v2 --bucket skai-storybook --max-items 1 --output json --query "KeyCount"
```

The count must be `0`. Do not delete the bucket (see "Why a redirect" above).

### 7. Back out, if it is ever needed

Run step 4 with `Enabled = $false` and `FunctionAssociations` set to
`[pscustomobject]@{ Quantity = 0 }` (with no `Items`). That returns the distribution
to its 2026-09-25 state. Browsers that saw the 301 keep it for up to a day
(`max-age=86400`).

## What this does not change

- docs.skai.trade/ui and its pipeline: untouched.
- The wallet gate letting any wallet in, and `/sb/` being public, on the **new**
  host: that is the same `storybook-auth/index.html`, and it is a separate security
  question for Casey, not part of this card.
