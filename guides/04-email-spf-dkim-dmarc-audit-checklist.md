---
title: "SPF, DKIM and DMARC audit checklist: check a domain's email authentication with dig, then automate it"
devto_tags:
  - email
  - dns
  - security
  - devops
hashnode_tags:
  - email
  - dns
  - security
  - devops
  - dmarc
---

# SPF, DKIM and DMARC audit checklist: check a domain's email authentication with dig, then automate it

Mail from your domain lands in spam, or a receiver reports that authentication failed, and the DNS zone "looks fine". Most of the time the cause is one of a small set of record mistakes: two SPF records, an SPF record that needs more than 10 DNS lookups, a DKIM selector nobody wrote down, or a DMARC record that was published but never moved past monitoring.

This checklist walks through each record with read-only `dig` queries, explains the traps, and then shows how to run the same audit from a script or a scheduled job. Every query below only reads public DNS. Nothing here changes a zone.

The examples use the reserved domain `example.com`. Replace it with the domain you are checking.

## Before you start

- Use the domain that appears in the `From:` header your users see. DMARC alignment is judged against that domain, not against the envelope sender.
- List every service that sends mail as that domain: your mail provider, a transactional email service, a CRM, a help desk, a billing tool. SPF has to cover all of them.
- Find the DKIM selector each sending service uses. It is usually shown in that service's DNS setup page, or in the `s=` tag of the `DKIM-Signature` header of a message it sent.

## 1. MX: does the domain receive mail at all?

```bash
dig +short MX example.com
```

What to look for:

- No MX records: mail for the domain may fall back to the address record, or not be delivered. Confirm this is intended.
- A single record of the form `0 .` is a "null MX" (RFC 7505). It tells senders the domain accepts no mail. That is correct for a domain that never receives mail, and a problem if it does.

## 2. SPF: one record, and no more than 10 DNS lookups

### 2.1 Find the record

```bash
dig +short TXT example.com
```

SPF is published as a TXT record that starts with `v=spf1`. TXT output is quoted, and long records are split into several quoted strings that receivers join together.

### 2.2 Trap: more than one SPF record

A domain must publish only one SPF record. If `dig` shows two TXT records that both start with `v=spf1`, receivers treat SPF as a permanent error (`permerror`), even if each record is valid on its own. Merge them into one record.

Count them:

```bash
dig +short TXT example.com | grep -c 'v=spf1'
```

### 2.3 Trap: the 10 DNS lookup limit

RFC 7208 limits SPF evaluation to 10 DNS lookups for mechanisms that query DNS: `include`, `a`, `mx`, `ptr`, `exists` and the `redirect` modifier. Each `include` counts as one lookup, and the lookups inside the included record count too. Going over 10 produces `permerror`.

The `ptr` mechanism is discouraged and expensive; avoid it.

To count by hand, start with the domain's own record and follow every `include` and `redirect`:

```bash
# The domain's SPF record
dig +short TXT example.com | grep 'v=spf1'

# Then, for each include: or redirect= target, repeat:
dig +short TXT _spf.example.com | grep 'v=spf1'
```

Keep a running total. Nested includes are easy to miss, and a provider can change what its own SPF record includes without telling you.

Also note:

- `-all` (fail) and `~all` (softfail) behave differently at receivers. `+all` allows anyone to send as the domain and should never be published. `?all` is neutral.
- Void lookups (queries that return no records) have their own limit of 2 in RFC 7208.

### 2.4 Trap: SPF alone does not protect the visible From address

SPF checks the envelope sender (the return path), which can be a different domain from the one in `From:`. That is why SPF or DKIM needs to be combined with DMARC alignment.

## 3. DKIM: you need the selector

A DKIM public key is published at `<selector>._domainkey.<domain>`. DNS has no way to list all selectors for a domain, so you have to know which ones to query.

```bash
dig +short TXT selector1._domainkey.example.com
```

What to look for:

- `NXDOMAIN` or an empty answer: no key at that selector. It does not prove DKIM is off; you may be querying the wrong selector.
- A record with an empty `p=` tag: the key has been revoked.
- `k=rsa` is the common key type. Very short RSA keys are considered weak; 2048-bit keys are the usual recommendation.
- If the answer is a CNAME, follow it. Some providers publish the selector as a CNAME to a key they host.

To find the selector in use, look at a received message's headers:

```text
DKIM-Signature: v=1; a=rsa-sha256; d=example.com; s=selector1; ...
```

Here `d=` is the signing domain and `s=` is the selector.

## 4. DMARC: read the policy, then check alignment

```bash
dig +short TXT _dmarc.example.com
```

A DMARC record starts with `v=DMARC1`. The tags that matter most:

| Tag | Meaning | Common trap |
| --- | --- | --- |
| `p=` | Policy for the domain: `none`, `quarantine`, `reject` | Staying at `p=none` forever. `none` only asks for reports; it does not ask receivers to act on failures. |
| `sp=` | Policy for subdomains | Missing `sp=` means subdomains inherit `p=`. Attackers often spoof unused subdomains. |
| `pct=` | Percentage of messages the policy applies to | A low `pct=` left in place after rollout means most mail is not covered by the policy. |
| `rua=` | Address for aggregate reports | Without `rua=`, you get no reports and cannot tell whether legitimate senders pass. |
| `adkim=`, `aspf=` | DKIM and SPF alignment: `r` (relaxed) or `s` (strict) | Strict alignment breaks senders that use a subdomain of your domain. |

A safe rollout order is usually:

1. Publish `p=none` with `rua=` and read the aggregate reports.
2. Fix every legitimate sender so that SPF or DKIM passes and aligns with the `From:` domain.
3. Move to `p=quarantine`, then `p=reject`, watching reports at each step.

Other traps:

- Two DMARC records at `_dmarc.example.com`. Receivers cannot apply a policy when there is more than one.
- A subdomain with no DMARC record of its own uses the organizational domain's policy. Check subdomains that send mail.

## 5. A short manual checklist

1. `dig +short MX example.com`: mail is received as expected, or null MX is intended.
2. Exactly one `v=spf1` TXT record.
3. SPF DNS lookups, including nested includes, are 10 or fewer.
4. SPF ends with `-all` or `~all`, never `+all`.
5. Every sending service has a DKIM key at its selector, and the key is not revoked.
6. Exactly one DMARC record at `_dmarc`.
7. DMARC has `rua=`, and `p=` has moved beyond `none` once reports show legitimate mail passes.
8. Subdomain policy (`sp=`) is deliberate.

## 6. Automate the audit with an API

Doing this by hand for one domain is fine. Doing it for several domains, or after every DNS change, is where a script helps. The [Email Domain Security and DNS Audit API on API.market](https://api.market/store/lopsided-brittle/email-dns-audit-api?utm_source=devto&utm_medium=article&utm_campaign=apimarket-q1-sprint&utm_content=post-email-dns-audit_mid-box) reads the same public MX, SPF, DKIM and DMARC records and returns a 0-100 score, a letter grade, per-check findings and recommendations.

It audits one domain per call. Send your API.market subscription key in the `x-api-market-key` header.

### POST

```bash
curl -sS -X POST "https://prod.api.market/api/v1/lopsided-brittle/email-dns-audit-api/v1/email-audit" \
  -H "x-api-market-key: $API_MARKET_KEY" \
  -H "Content-Type: application/json" \
  -d '{"domain": "example.com", "check_dkim": true}'
```

### GET, with your own DKIM selectors

`dkim_selectors` accepts up to 6 selectors. Pass the selectors your sending services actually use, because selectors cannot be discovered from DNS alone.

```bash
curl -sS -G "https://prod.api.market/api/v1/lopsided-brittle/email-dns-audit-api/v1/email-audit" \
  -H "x-api-market-key: $API_MARKET_KEY" \
  --data-urlencode "domain=example.com" \
  --data-urlencode "dkim_selectors=selector1,selector2" \
  --data-urlencode "check_dkim=true" \
  --data-urlencode "include_records=false"
```

Parameters:

| Name | Required | Description |
| --- | --- | --- |
| `domain` | yes | Domain name or email address. For an email address only the part after `@` is used. |
| `dkim_selectors` | no | Up to 6 selectors. Array in a POST body, comma-separated in a GET query. |
| `check_dkim` | no | Whether to probe DKIM selectors. Default `true`. |
| `include_records` | no | Whether to include raw DNS records. Default `false`. |

### Fields that map to the checklist

| Checklist item | Response field |
| --- | --- |
| Overall result | `score`, `grade`, `score_breakdown` (`mx`, `spf`, `dmarc`, `dkim` and their `max`) |
| MX present or null MX | `mx.status`, `mx.null_mx`, `mx.null_mx_conflict`, `mx.records` |
| More than one SPF record | `spf.multiple_records` |
| SPF 10 lookup limit | `spf.dns_lookup_count`, `spf.lookup_limit`, `spf.lookup_limit_exceeded` |
| SPF void lookups, redirect, includes | `spf.void_lookup_count`, `spf.void_lookup_limit_exceeded`, `spf.redirect`, `spf.includes` |
| SPF `all` qualifier | `spf.all_qualifier` |
| DKIM selectors probed | `dkim.status`, `dkim.selectors_checked`, `dkim.results[]` (`selector`, `found`, `revoked`, `key_type`, `key_bits`, `weak_key`, `flags`) |
| DMARC policy | `dmarc.status`, `dmarc.tags.p`, `dmarc.tags.sp`, `dmarc.tags.pct`, `dmarc.effective_policy`, `dmarc.multiple_records` |
| What to fix | `recommendations[]` (`code`, `severity`, `message`) |

`dkim.status` of `not_found_probed` means no key was found among the selectors that were probed. As the API notes, that does not prove DKIM is unconfigured; pass your selectors in `dkim_selectors`.

### Print the score and recommendations

```python
import os
import requests

response = requests.post(
    "https://prod.api.market/api/v1/lopsided-brittle/email-dns-audit-api/v1/email-audit",
    headers={
        "x-api-market-key": os.environ["API_MARKET_KEY"],
        "Content-Type": "application/json",
    },
    json={"domain": "example.com", "check_dkim": True},
    timeout=30,
)
response.raise_for_status()
report = response.json()
print(report["domain"], report["score"], report["grade"])
for rec in report["recommendations"]:
    print(rec["severity"], rec["code"], "-", rec["message"])
```

### Errors

| HTTP status | Code | Meaning |
| --- | --- | --- |
| 400 | `INVALID_INPUT` | `domain` is missing or has the wrong type |
| 400 | `INVALID_DOMAIN` | Send a full domain name |
| 400 | `DOMAIN_NOT_ALLOWED` | IP addresses and internal or reserved names are refused |
| 400 | `UNKNOWN_FIELD` | Use only `domain`, `dkim_selectors`, `check_dkim` and `include_records` |
| 401 | `UNAUTHORIZED` | API key missing or invalid |

Keep the key in an environment variable or a CI secret. Do not commit it.

## Limits of any DNS audit

- Results describe public DNS records at query time. They are not a deliverability guarantee.
- A DNS check cannot see how a specific message was signed. For that, read the `Authentication-Results` header of a received message, or DMARC aggregate reports.
- MTA-STS, TLS-RPT and BIMI are separate records and are not covered by the checks above.

## Further reading

The request examples, parameters and response fields in section 6 follow the API's published quickstart. The product page is [Email Domain Security and DNS Audit](https://api.market/store/lopsided-brittle/email-dns-audit-api?utm_source=devto&utm_medium=article&utm_campaign=apimarket-q1-sprint&utm_content=post-email-dns-audit_footer-cta). Disclosure: the API linked in this article is my own product on API.market.
