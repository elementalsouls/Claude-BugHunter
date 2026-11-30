# hunt-k8s — Pattern Library

> Cited public examples behind `hunt-k8s`. The **18 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-k8s/SKILL.md`. This skill previously asserted `report_count: 13` with no backing corpus in this directory; it is now reconciled to what is actually cited (18), per the convention in this directory's README.

## Cited Public Examples

### Exposed control plane, dashboard, and registry
- **Source:** The largest Kubernetes bounty paid on the platform: an internal cluster's API server answering with no authorization, giving RCE and exposed credentials (<https://hackerone.com/reports/455645>, $25,000). A Kubernetes Dashboard left reachable to the internet (<https://hackerone.com/reports/1418101>), a Docker Registry HTTP API v2 exposed over plain HTTP with no authentication, allowing image pull and push (<https://hackerone.com/reports/347296>), and a second open registry whose images carried an image-hosting service's source code and secret keys (<https://hackerone.com/reports/179103>).
- **Pattern shape:** The API server, dashboard, and registry are the three doors into a cluster. Any of them answering anonymously on a routable address is game over: list secrets, spawn privileged pods, or read and poison the images everyone pulls.
- **Key trick:** Probe `:6443`, `:8080`, and `:443` for `/api`, `/apis`, and `/version` without credentials; probe `:5000/v2/_catalog` for registries. An anonymous 200 on any of these is the finding — do not escalate further on a production cluster without explicit scope.

### Container escape and worker isolation failures
- **Source:** Two escapes from a CI build worker to arbitrary file reads on the host, reported twice after the first fix (<https://hackerone.com/reports/697055>, $2,000; <https://hackerone.com/reports/694181>, $2,000); the canonical runc container-breakout CVE with a public exploit (<https://hackerone.com/reports/495495>, CVE-2019-5736); and a kubelet `/logs` file server that followed pod-created symlinks inside `/var/log`, escalating a pod to root read of the node's filesystem (<https://hackerone.com/reports/1036886>).
- **Pattern shape:** CI/CD runners execute attacker-controlled code by design; the question is what the pod can reach. Missing seccomp/AppArmor, mounted host paths, and old runtimes turn a build job into host access, and the kubelet's own file-serving endpoints are a second path out.
- **Key trick:** From inside the pod, inventory what the runtime forgot: `/proc/1/root`, host mounts, the node metadata endpoint, the service account token at `/var/run/secrets/kubernetes.io/serviceaccount`, and any file-serving endpoint the kubelet exposes. The token's permissions are usually the real bug.

### Authentication and policy bypass in cluster components
- **Source:** Validation bypass in the AWS IAM Authenticator for Kubernetes (<https://hackerone.com/reports/1580493>, $2,500), half-blind SSRF in the cloud-controller-manager escalated to full SSRF (<https://hackerone.com/reports/776017>, $5,000), a NetworkPolicy bypass where completed pods still received traffic under a cloud VPC CNI (<https://hackerone.com/reports/3328291>), and unauthenticated kubelet denial of service through metric-label cardinality exhaustion (<https://hackerone.com/reports/774896>).
- **Pattern shape:** The control plane's pluggable edges — authenticators, cloud controllers, CNI policy engines, the kubelet's metrics server — each re-implement a security decision, and each can be talked around.
- **Key trick:** Diff what the policy says against what the data path does: craft tokens at validation boundaries, reach cloud metadata through the controller's own requests, test whether policy applies to pods in every lifecycle state rather than only Running, and treat an unauthenticated metrics endpoint as a cheap availability finding.

### Ingress-nginx as attack surface
- **Source:** Code injection through the `permanent-redirect` annotation (<https://hackerone.com/reports/2039464>, $2,500), service-account token and secret retrieval through custom snippet annotations by a principal holding only restricted permissions (<https://hackerone.com/reports/1249583>), an authentication bypass built on a `<public>..%2F<protected>` path collision (<https://hackerone.com/reports/1357948>), and path-parameter injection by a tenant allowed to create ingresses in a multi-tenant cluster (<https://hackerone.com/reports/2701701>).
- **Pattern shape:** Ingress-nginx turns annotations into nginx config. Any annotation a tenant can set is a config-injection primitive, and the ingress's own service account is usually over-privileged.
- **Key trick:** Enumerate which annotations the admission controller allows, then inject into the ones that string-concatenate into directives. Path-normalization mismatches between the ingress and the app behind it (`..%2F`) bypass per-path auth.

### GitOps and release tooling
- **Source:** A CSRF in Argo CD that compromises the whole cluster through its own GitOps pipeline (<https://hackerone.com/reports/2326194>, $4,660, CVE-2024-22424) and a git argument injection in the Kubernetes release-sdk (<https://hackerone.com/reports/1763704>, $100).
- **Pattern shape:** The pipeline that deploys to the cluster is part of the cluster's attack surface; a browser-level bug in the GitOps UI or a shell-out in release tooling reaches production faster than any pod exploit.
- **Key trick:** Treat the CD system as the crown jewel: audit its session/CSRF posture and every place it passes user input to git or shell.
