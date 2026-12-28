---
title: "OpenAPI breaking changes: a checklist and a CI gate that fails the build on incompatible API changes"
devto_tags:
  - openapi
  - api
  - cicd
  - github
hashnode_tags:
  - openapi
  - api
  - cicd
  - githubactions
  - devops
---

# OpenAPI breaking changes: a checklist and a CI gate that fails the build on incompatible API changes

A pull request edits `openapi.yaml`, CI is green, and a client breaks in production a day later. The spec was valid before and after. What changed is the contract: a field clients relied on disappeared, or a response type changed.

This article lists the OpenAPI changes that commonly break existing clients, shows how to compare two versions, and builds a GitHub Actions gate that fails when a comparison reports breaking changes.

## What "breaking" means here

A change is breaking when an existing client that worked against the old spec can fail against the new one, without the client changing anything. Adding things is usually safe. Removing things, or making something stricter, usually is not.

Compare the spec that is currently released (the base) with the spec in the pull request (the head).

## Common breaking changes

| Change | Why it breaks clients |
| --- | --- |
| A path is removed | Clients calling that path get an error. |
| An operation (method) on a path is removed | Same as removing the path, for that method. |
| A response property type changes, for example `integer` to `string` | Generated clients and parsers that expect the old type fail or misread the value. |
| A response property is removed | Clients that read it get nothing. |
| A new required request parameter is added | Existing clients do not send it. |
| An optional request parameter or body property becomes required | Same. |
| A request property type changes | The server may reject requests the client still sends in the old type. |
| An enum value is removed from a request | Clients that still send it are rejected. |
| An enum value is added to a response | Clients that switch on known values may not handle the new one. Whether this is breaking depends on how clients are written. |
| A response status code that clients handle is removed | Clients lose the branch they used. |
| A security requirement is added or changed | Clients without the new credentials are rejected. |
| The server URL or base path changes | Clients call the old location. |

Usually non-breaking:

- Adding a new path or operation.
- Adding an optional request parameter.
- Adding a response property that clients can ignore.
- Changing descriptions, summaries or examples.

Descriptions and examples do not change the contract, but a diff tool that reports them will create noise in reviews. It helps if the comparison can ignore them.

## Check the spec is valid before you diff it

A diff is only meaningful if both documents parse and their `$ref` pointers resolve. A local `$ref` that points to a component that does not exist makes the comparison fail rather than produce a result. Resolve or fix broken references first.

Also keep an eye on size. Large specs with deep nesting can hit tool limits; split or simplify them if a comparison is refused for size or complexity.

## Semantic versioning as the signal

If your API follows semantic versioning:

- Breaking changes call for a major version bump.
- Backward-compatible additions call for a minor bump.
- Fixes that do not change the contract call for a patch bump.

A CI gate can report the recommended bump next to the list of breaking changes, so the reviewer sees both.

## Automate the comparison

The [OpenAPI Breaking-Change Diff API on API.market](https://api.market/store/lopsided-brittle/openapi-breaking-change-diff-api?utm_source=devto&utm_medium=article&utm_campaign=apimarket-q1-sprint&utm_content=post-openapi-diff_mid-box) compares two OpenAPI 3.0 or 3.1 documents and returns a structured report: a `compatible` flag, a `recommended_semver_bump`, and lists of breaking and non-breaking changes.

- Endpoint: `POST https://prod.api.market/api/v1/lopsided-brittle/openapi-breaking-change-diff-api/v1/diff`
- Authentication: `x-api-market-key: $API_MARKET_KEY` (`x-magicapi-key` is accepted as a compatible alias).
- Body: `base` and `head`, each an object, a JSON string, or a YAML string. Optional `options.ignore_descriptions` and `options.ignore_examples` default to `true`.
- Limits: each JSON spec up to 131,072 bytes, each YAML spec up to 65,536 bytes, whole body up to 524,288 bytes.

### The sample comparison

The sample compares two small OpenAPI 3.0.3 documents for a "Pets" API. In the head, `GET /pets` returns `id` as a `string` instead of an `integer`, and `GET /pets/{id}` has been removed.

```bash
curl -sS -X POST "https://prod.api.market/api/v1/lopsided-brittle/openapi-breaking-change-diff-api/v1/diff" \
  -H "x-api-market-key: $API_MARKET_KEY" \
  -H "Content-Type: application/json" \
  -d '{"base":{"openapi":"3.0.3","info":{"title":"Pets","version":"1.0.0"},"paths":{"/pets":{"get":{"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"object","required":["id"],"properties":{"id":{"type":"integer"},"name":{"type":"string"}}}}}}}}},"/pets/{id}":{"get":{"parameters":[{"name":"id","in":"path","required":true,"schema":{"type":"integer"}}],"responses":{"200":{"description":"ok"}}}}}},"head":{"openapi":"3.0.3","info":{"title":"Pets","version":"1.0.0"},"paths":{"/pets":{"get":{"responses":{"200":{"description":"ok","content":{"application/json":{"schema":{"type":"object","required":["id"],"properties":{"id":{"type":"string"},"name":{"type":"string"}}}}}}}}}}}}'
```

The verified sample response (HTTP 200):

```json
{
  "compatible": false,
  "recommended_semver_bump": "major",
  "summary": {
    "total_changes": 2,
    "breaking_count": 2,
    "non_breaking_count": 0,
    "endpoints_added": 0,
    "endpoints_removed": 1,
    "endpoints_modified": 1,
    "base_openapi_version": "3.0.3",
    "head_openapi_version": "3.0.3"
  },
  "breaking_changes": [
    {
      "code": "RESPONSE_TYPE_CHANGED",
      "category": "response_schema",
      "json_pointer": "/paths/~1pets/get/responses/200/content/application~1json/schema/properties/id/type",
      "path": "/pets",
      "method": "get",
      "location": "application/json",
      "message": "Response property type changed incompatibly.",
      "migration_hint": "Update clients to parse the new response type.",
      "severity": "breaking"
    },
    {
      "code": "PATH_REMOVED",
      "category": "path",
      "json_pointer": "/paths/~1pets~1{id}",
      "path": "/pets/{id}",
      "message": "Path '/pets/{id}' was removed.",
      "migration_hint": "Clients calling this path must migrate to a replacement endpoint.",
      "severity": "breaking"
    }
  ],
  "non_breaking_changes": [],
  "meta": {
    "engine_version": "1.0.0",
    "compute_ms": 0,
    "base_bytes": 421,
    "head_bytes": 271
  }
}
```

How to read it:

- `compatible: false` and `recommended_semver_bump: "major"`.
- `summary.breaking_count` is 2: `RESPONSE_TYPE_CHANGED` and `PATH_REMOVED`.
- Each change has a `json_pointer` into the document, a `message` and a `migration_hint`.
- Identical documents return `recommended_semver_bump: "none"`.

### Gate on the response body, not the HTTP status

The API answers a successful comparison with HTTP 200 even when it finds breaking changes. Your script has to read `compatible` and fail the job when it is `false`.

```bash
#!/usr/bin/env bash
set -euo pipefail

# base.json and head.json are your OpenAPI documents.
jq -n --slurpfile base base.json --slurpfile head head.json \
  '{base: $base[0], head: $head[0]}' > diff-request.json

curl -sS -X POST "https://prod.api.market/api/v1/lopsided-brittle/openapi-breaking-change-diff-api/v1/diff" \
  -H "x-api-market-key: $API_MARKET_KEY" \
  -H "Content-Type: application/json" \
  --data @diff-request.json > diff-response.json

jq '.breaking_changes[] | "\(.code) \(.path // "") - \(.message)"' diff-response.json

if [ "$(jq -r '.compatible' diff-response.json)" != "true" ]; then
  echo "Breaking changes found (recommended bump: $(jq -r '.recommended_semver_bump' diff-response.json))"
  exit 1
fi
echo "No breaking changes."
```

## GitHub Actions CI gate

The workflow below compares the spec on the base branch of a pull request with the spec in the pull request. It runs only when the spec file changes.

Store the API key as a repository secret named `API_MARKET_KEY`. Do not put the key in the workflow file.

```yaml
name: OpenAPI breaking-change gate

on:
  pull_request:
    paths:
      - "openapi.json"

permissions:
  contents: read

jobs:
  diff:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - name: Get base and head specs
        env:
          BASE_REF: ${{ github.base_ref }}
        run: |
          git fetch origin "$BASE_REF"
          git show "origin/$BASE_REF:openapi.json" > base.json
          cp openapi.json head.json
          jq -n --slurpfile base base.json --slurpfile head head.json \
            '{base: $base[0], head: $head[0]}' > diff-request.json

      - name: Compare specs
        env:
          API_MARKET_KEY: ${{ secrets.API_MARKET_KEY }}
        run: |
          http_code=$(curl -sS -o diff-response.json -w "%{http_code}" -X POST \
            "https://prod.api.market/api/v1/lopsided-brittle/openapi-breaking-change-diff-api/v1/diff" \
            -H "x-api-market-key: $API_MARKET_KEY" \
            -H "Content-Type: application/json" \
            --data @diff-request.json)
          if [ "$http_code" != "200" ]; then
            echo "Diff request failed with HTTP $http_code"
            cat diff-response.json
            exit 1
          fi
          jq '.breaking_changes[] | "\(.code) \(.path // "") - \(.message)"' diff-response.json
          if [ "$(jq -r '.compatible' diff-response.json)" != "true" ]; then
            echo "Breaking changes found (recommended bump: $(jq -r '.recommended_semver_bump' diff-response.json))"
            exit 1
          fi
          echo "No breaking changes."
```

Notes:

- The example assumes a JSON spec named `openapi.json`. `base` and `head` also accept a YAML string, so a YAML spec can be sent as a JSON string.
- The step fails on a non-200 response as well, so an invalid key or an unresolved `$ref` does not pass silently.
- If a breaking change is intentional, handle it as a release decision: bump the major version and give clients a migration path, rather than removing the gate.
- Pull requests from forks do not receive repository secrets by default. Decide how those pull requests should be checked before relying on the gate.

### Errors

| HTTP status | Code | Meaning |
| --- | --- | --- |
| 400 | `unresolved_ref` | A local `$ref` points to a component that does not exist |
| 401 | `unauthorized` | API key missing or invalid |
| 413 | `complexity_limit_exceeded` | A spec, the body, or document complexity exceeds the limits |
| 415 | `unsupported_media_type` | POST body is not `Content-Type: application/json` |

## Further reading

The curl examples, CI gate script, response and error table follow the API's published quickstart. The product page is [OpenAPI Breaking-Change Diff API](https://api.market/store/lopsided-brittle/openapi-breaking-change-diff-api?utm_source=devto&utm_medium=article&utm_campaign=apimarket-q1-sprint&utm_content=post-openapi-diff_footer-cta). Disclosure: the API linked in this article is my own product on API.market.
