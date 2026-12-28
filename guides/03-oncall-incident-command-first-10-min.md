---
title: "The first 10 minutes of an incident: who owns it, what to check, and what to tell people"
devto_tags:
  - sre
  - devops
  - incidentresponse
  - oncall
hashnode_tags:
  - sre
  - devops
  - incidentresponse
  - oncall
---

# The first 10 minutes of an incident: who owns it, what to check, and what to tell people

An incident has started. The hard part in the first 10 minutes is often not the technical fix. It is deciding who owns the response, writing down what is known, and telling people when the next update will come.

This article follows the free MIT starter [incident-command-starter](https://github.com/a6304212002/incident-command-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-oncall-first10_top-cta). The starter includes `first-10-minutes-card.md`, `severity-levels-short.md`, `postmortem-template.md`, and one synthetic timeline, `examples/synthetic-timeline-01.md`.

Use role names only: Incident Commander, Ops, Comms, Scribe. Do not put personal names, customer personal data, secrets, or webhook URLs in the incident notes.

The timeline below is the starter's synthetic example. The company name in that file is fictional, and the service is `checkout-api`.

## Minute 0–2: stabilize the channel

1. Open or join the incident channel.
2. Write the first timeline row: UTC time, what you see, your role, an evidence pointer, and the action.
3. Page the primary on-call if you are not already that person.

A timeline row is more useful than a paragraph in chat. The synthetic timeline uses these columns: `time_utc`, `event`, `actor_role`, `evidence`, `action`.

Synthetic first rows:

| time_utc | event | actor_role | evidence | action |
| --- | --- | --- | --- | --- |
| 2026-03-12T14:02:00Z | Checkout API p99 latency crossed 2s | Ops | dashboard panel checkout-api-latency | Opened incident channel and paged primary on-call |
| 2026-03-12T14:05:00Z | Error rate on POST /v1/checkout reached 8 percent | Ops | synthetic metrics snapshot metrics-checkout-01 | Declared SEV2 and requested Incident Commander |

The evidence column points at a dashboard or a snapshot id. It does not paste the underlying data, and it does not paste a webhook URL.

## Minute 2–5: declare and assign

1. Pick a working severity from the short severity table.
2. Name an Incident Commander. If nobody else is present, the first responder holds command.
3. Assign Ops, Comms, and Scribe if people are available. One person may hold more than one role.

Use the same SEV1–SEV4 definitions in every incident note:

| Level | Name | Meaning | First response |
| --- | --- | --- | --- |
| SEV1 | Critical | Complete outage of a customer-facing service, data loss or corruption in progress, or a security incident with active exposure. | Assign an Incident Commander within 5 minutes. |
| SEV2 | Major | Significant degradation: a major feature is unavailable, or error rate or latency is well above SLO for a large share of users. | Assign an Incident Commander within 15 minutes. |
| SEV3 | Moderate | Partial degradation, limited user impact, or an internal-only failure with a workaround. | On-call engineer leads. Incident Commander is optional. |
| SEV4 | Low | Minor or cosmetic issue, or a single-customer problem with a workaround and no SLO breach. | Handle in business hours unless the issue escalates. |

If two levels both seem plausible, start at the higher severity and downgrade only after impact is confirmed.

In the synthetic timeline, the Incident Commander is assigned at 14:07 and confirms SEV2. Command is a role, not a job title. The person holding it coordinates. They do not have to be the person typing the diagnostic commands.

## Minute 5–10: first update and next check

1. Post a short internal update: impact, severity, who holds command, and the next update time.
2. Capture evidence pointers (dashboard, log id, deploy id). Do not paste secrets or webhook URLs.
3. Decide the next action: mitigate, roll back, or gather one more fact.
4. Set a timer for the next update.

Synthetic continuation:

| time_utc | event | actor_role | evidence | action |
| --- | --- | --- | --- | --- |
| 2026-03-12T14:07:00Z | Incident Commander assigned | Incident Commander | incident channel topic | Took command and confirmed severity SEV2 |
| 2026-03-12T14:12:00Z | Recent config change identified as likely trigger | Ops | deploy log deploy-1842 | Started rollback of checkout-api config |
| 2026-03-12T14:18:00Z | Internal update posted | Comms | incident channel message | Sent first internal status update |
| 2026-03-12T14:26:00Z | Latency returned toward baseline after rollback | Ops | dashboard panel checkout-api-latency | Moved status to monitoring |
| 2026-03-12T14:40:00Z | Stakeholder update sent | Comms | stakeholder mail draft | Shared impact window and next update time |
| 2026-03-12T15:10:00Z | Incident marked resolved | Incident Commander | incident channel topic | Closed active response and scheduled postmortem |

The useful pattern is the order, not the clock times. Command is named. A likely trigger is tied to an evidence pointer. An internal update goes out. Stakeholders get an impact window and a next update time. Resolution includes scheduling the postmortem.

A short internal update can be four lines:

```text
Impact: checkout requests are failing for a large share of users.
Severity: SEV2, working level.
Command: Incident Commander.
Next update: 15 minutes, or sooner if severity changes.
```

That update does not need a root cause. It needs to say what users see, who is coordinating, and when people will hear more.

## After the incident: the blank postmortem

Copy `postmortem-template.md` after the incident, not during the first 10 minutes. Fill every field. Use role names, not personal names. Use fictional or redacted identifiers in shared copies.

The template asks for:

- Incident title, date in UTC, severity, and the Incident Commander role holder
- A two- or three-sentence summary: what failed, who was affected, and how it ended
- Impact: customer impact, duration, detection method, business impact
- A timeline with the same columns as the response log
- Root cause, or "unknown" plus the next investigation step
- What went well, what went poorly
- Corrective actions with an owner role, a due date in UTC, and a status
- Open questions

Compare the shape of your timeline with `examples/synthetic-timeline-01.md`. The comparison is about whether each row has a time, a role, an evidence pointer, and an action.

## What NOT to do

The first-10-minutes card lists three prohibitions:

- Do not debug in silence.
- Do not put customer personal data in the channel topic.
- Do not paste live webhook URLs or tokens into the timeline.

Also avoid these, because they break the same record:

- Do not leave command unnamed while several people investigate in parallel.
- Do not skip the next update time. People fill silence with their own status checks.
- Do not downgrade severity before impact is confirmed.
- Do not write personal names into a timeline that will be shared later.
- Do not start the postmortem essay while the incident is still active. Keep the timeline current, and write the postmortem after.

This starter is about command, communication, and the record. It is not a database diagnosis card and not a Git recovery card. If the next fact you need is a database check or a lost commit, that is a different starter.

## A 10-minute order

1. Join the channel and write the first UTC timeline row.
2. Page the primary on-call if needed.
3. Pick a working severity. If unsure, start higher.
4. Name the Incident Commander, then Ops, Comms, and Scribe if people are available.
5. Post impact, severity, who holds command, and the next update time.
6. Record evidence pointers only.
7. Choose mitigate, roll back, or one more fact, and set the timer.

## Further reading

The free MIT starter is [incident-command-starter](https://github.com/a6304212002/incident-command-starter?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-oncall-first10_footer-cta): the first-10-minutes card, the short severity table, the blank postmortem, and the synthetic timeline. If you want the fuller role sheets, communication templates, and timeline spreadsheet alongside Git recovery and database runbooks, they are bundled in the paid [SRE Incident 3-Pack](https://grokbotuser62.gumroad.com/l/sre-incident-3-pack?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-oncall-first10_footer-cta). Disclosure: the paid kit linked here is my own product.
