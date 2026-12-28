---
title: "CrashLoopBackOff and OOMKilled: A Read-Only First-10-Minutes Triage Order for Kubernetes and Docker"
devto_tags: [kubernetes, docker, devops, sre]
hashnode_tags: [kubernetes, docker, devops, sre, troubleshooting]
---

# CrashLoopBackOff and OOMKilled: A Read-Only First-10-Minutes Triage Order for Kubernetes and Docker

When a container enters `CrashLoopBackOff` or exits with code `137`, the fastest way to lose the root cause is to restart the workload before capturing the last termination state and previous logs. Deleting a crashing Pod wipes `kubectl logs --previous`, and running `docker compose down -v` removes both containers and volumes you may still need for evidence.

This walkthrough gives a strictly read-only first-10-minutes order for Kubernetes and Docker. It follows the free MIT starter [container-incident-starter](https://github.com/a6304212002/container-incident-starter?utm_source=devto&utm_medium=article&utm_campaign=container-kit-launch&utm_content=post-container-first10_top-cta), which contains `fault-layer-card.md`, a slim read-only `scripts/k8s_triage.sh`, and Markdown runbooks for `OOMKilled`, `CrashLoopBackOff`, and `ImagePullBackOff`.

All commands below are bounded snapshots. None of them change cluster or host state, none stream indefinitely, and none read Kubernetes Secrets, ConfigMap contents, or container environment variables. Examples use synthetic names such as namespace `prod-orders`, Pod `payments-worker-7c9d4b6f8-x2k9m`, and container `payments-worker`.

## Minute 0–2: pick the fault layer before guessing

Container failures often look identical from an alert dashboard: a service returns `502` or `503` while Pods restart. Separate the fault layer first so you do not chase an application bug when the image never pulled, or raise memory limits when a probe is killing a healthy startup.

| Symptom | Likely fault layer | First Kubernetes check | First Docker check |
| --- | --- | --- | --- |
| `OOMKilled` or exit code `137` | Memory limit or host memory pressure | `kubectl get pod <pod> -n <ns> -o json` (inspect `lastState.terminated`) | `docker inspect --format '{{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} mem={{.HostConfig.Memory}}' <container>` |
| `CrashLoopBackOff` with exit code `1` or `2` | Application startup, bad config path, or missing dependency | `kubectl logs <pod> -n <ns> --previous --tail=200` | `docker logs --tail=200 <container>` |
| `ImagePullBackOff` or `ErrImagePull` | Registry auth, wrong tag, or network egress | `kubectl describe pod <pod> -n <ns>` (Events section) | `docker image inspect --format '{{.Id}} {{.RepoTags}}' <image>` |
| `Pending` with no container start | Scheduler resources, node taint, or unbound PVC | `kubectl get events -n <ns> --sort-by=.lastTimestamp` | `docker system df` |
| Running container fails readiness | Probe path, timeout, or slow warm-up | `kubectl describe pod <pod> -n <ns>` (Liveness/Readiness events) | `docker inspect --format '{{.State.Status}} health={{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' <container>` |

Two boundaries keep triage safe during a live incident:

1. Never paste raw `docker inspect <container>` output into an incident ticket or chat. Full JSON inspect includes `.Config.Env`, which can expose tokens and database passwords. Always pass an explicit `--format` template that selects only state and resource fields.
2. Never inspect Secret objects or dump ConfigMaps as YAML during initial triage, and never run `docker compose config`, which renders resolved environment values.

## Minute 2–5: capture Kubernetes state without touching Secrets

Start with a bounded view of non-Ready Pods and recent warning events in the affected namespace:

```bash
kubectl get pods -n prod-orders -o wide
kubectl get events -n prod-orders --field-selector type=Warning --sort-by=.lastTimestamp
```

Once you have the failing Pod name, inspect its status and events, then pull the previous container's log tail before the next restart cycle rotates it:

```bash
kubectl describe pod payments-worker-7c9d4b6f8-x2k9m -n prod-orders
kubectl logs payments-worker-7c9d4b6f8-x2k9m -n prod-orders -c payments-worker --previous --tail=200
```

If the container is in `CreateContainerConfigError` or `ImagePullBackOff`, `--previous` will have no log yet because the process never started. In that case, the `Events` block at the bottom of `kubectl describe pod` gives the exact kubelet message.

To check whether the problem is isolated to one Pod or linked to storage, routing, or node pressure, run these four read-only checks:

```bash
kubectl get endpointslices -n prod-orders
kubectl get pvc -n prod-orders
kubectl get nodes -o wide
kubectl top pods -n prod-orders
```

If `metrics-server` is not installed in the cluster, `kubectl top pods` will report metrics unavailable; record that and move on rather than installing anything during an incident.

## Minute 5–8: read the three most common failure modes

### 1. OOMKilled (exit code `137`)

Exit code `137` means `128 + 9` (`SIGKILL`). On Linux cgroups, the kernel OOM killer sends `SIGKILL` when a container exceeds its memory limit, or when the host itself runs out of memory.

Check `lastState.terminated.reason` in `kubectl describe pod` or `kubectl get pod <pod> -n <ns> -o json`:

- If `reason` is `OOMKilled` and `exitCode` is `137`, compare the container's `limits.memory` against its normal working set.
- If `exitCode` is `137` without `OOMKilled`, check whether a liveness probe killed a slow process or whether `terminationGracePeriodSeconds` expired during a rollout.

On Docker hosts, verify the flag directly with a field-allowlisted `docker inspect` template and a single non-streaming stats sample:

```bash
docker inspect --format '{{.Name}} status={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} mem_limit={{.HostConfig.Memory}} started={{.State.StartedAt}} finished={{.State.FinishedAt}}' payments-worker
docker stats --no-stream payments-worker
```

Notice `--no-stream` on `docker stats`. Avoid bare `docker stats` or `docker logs -f` when collecting evidence; bounded commands exit cleanly and can be pasted straight into an incident timeline.

### 2. CrashLoopBackOff

`CrashLoopBackOff` is not a root cause by itself. It is kubelet backing off (`10s`, `20s`, `40s`, up to `5m`) because the container keeps exiting shortly after start.

Work through three checks in order:

1. Read the exit code in `lastState.terminated.exitCode` (`1` or `2` usually points to an application error or bad CLI flag; `126` or `127` points to a non-executable or missing entrypoint binary; `137` points to `SIGKILL` or OOM; `143` points to `SIGTERM`).
2. Read the last 200 lines of `kubectl logs ... --previous --tail=200` (or `docker logs --tail=200 payments-worker`).
3. Check whether a liveness probe is firing before the process finishes booting. If `kubectl describe pod` shows `Liveness probe failed` right before `Killing container`, the application may not be crashing on its own.

On Docker, you can also check bounded daemon events over a fixed window:

```bash
docker events --since 30m --until 0s --filter container=payments-worker
```

Passing both `--since` and `--until` keeps the command bounded so it never hangs waiting for new events.

### 3. ImagePullBackOff and ErrImagePull

When kubelet cannot pull `registry.example.com/payments-worker:2026.12.1`, check the `Events` block of `kubectl describe pod`:

- `manifest unknown` or `not found`: wrong image name, tag, or digest.
- `unauthorized` or `pull access denied`: missing or expired `imagePullSecrets` reference on the Pod or ServiceAccount (check only the secret name referenced on the Pod spec, never read the Secret object itself).
- `i/o timeout` or `dial tcp`: DNS, proxy, or egress firewall blocking the registry.

On Docker, inspect only safe image metadata and disk space:

```bash
docker image inspect --format '{{.Id}} tags={{.RepoTags}} created={{.Created}} size={{.Size}}' registry.example.com/payments-worker:2026.12.1
docker system df
```

A full `/var/lib/docker` partition can also cause image pulls and container writes to fail with confusing errors, so `docker system df` belongs in every host triage pass.

## Minute 8–10: redact and hand off an evidence snapshot

Before pasting logs into a shared incident channel or postmortem, strip credentials from any captured log lines:

- Key-value secrets (`password=`, `token=`, `api_key=`, `secret=`)
- `Authorization:` and `Bearer` headers
- Embedded URL credentials (`https://user:pass@host`)
- Private key blocks (`-----BEGIN ... PRIVATE KEY-----`)

Also verify your own permissions if a check returns `Forbidden`. In Kubernetes, a read-only on-call role should fail visibly on missing RBAC rather than returning an empty list that looks healthy. `kubectl auth can-i list pods -n prod-orders` confirms access without mutating anything.

### Five actions to avoid in the first 10 minutes

1. Do not run `kubectl delete pod` before saving `kubectl describe pod` and `kubectl logs --previous --tail=200`.
2. Do not run `docker compose down -v` or `docker system prune` while investigating disk or restart failures.
3. Do not run bare `docker inspect <container>` or `docker compose config` into a ticket, because both expose environment variables.
4. Do not run `kubectl get secrets`, `kubectl describe secret`, or `kubectl describe configmap` as part of standard triage.
5. Do not leave streaming commands (`kubectl get pods -w`, `kubectl logs -f`, `docker stats`) open inside an automated triage script.

## Scope and honest limits

The starter scripts and runbooks in `container-incident-starter` target Docker Engine (with Compose v2) and local Kubernetes clusters tested on `kind`, using bash 4+ and `kubectl` 1.27+. They are not tested on rootless Docker, Docker Desktop on macOS or Windows, Podman, Windows containers, cgroups v1 hosts, macOS system bash 3.2, managed Kubernetes services (EKS, GKE, AKS, OpenShift), or NetworkPolicy enforcement on the default `kind` CNI.

## Further reading

The free MIT starter is [container-incident-starter](https://github.com/a6304212002/container-incident-starter?utm_source=devto&utm_medium=article&utm_campaign=container-kit-launch&utm_content=post-container-first10_footer-cta): `fault-layer-card.md`, the slim read-only `scripts/k8s_triage.sh`, and Markdown runbooks for `OOMKilled`, `CrashLoopBackOff`, and `ImagePullBackOff`. For Git recovery, PostgreSQL/MySQL first-10-minutes triage, and on-call incident command runbooks in the same pure-Markdown format, see the paid [SRE Incident 3-Pack](https://grokbotuser62.gumroad.com/l/sre-incident-3-pack?utm_source=devto&utm_medium=article&utm_campaign=sre-3pack-launch&utm_content=post-container-first10_footer-cta). Disclosure: the paid kit linked here is my own product.
