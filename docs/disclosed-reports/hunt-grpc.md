# hunt-grpc — Pattern Library

> Cited public examples behind `hunt-grpc`. The **1 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-grpc/SKILL.md`. This skill previously asserted `report_count: 6` with no backing corpus in this directory; it is now reconciled to what is actually cited (1), per the convention in this directory's README.

## Cited Public Examples

### Unauthenticated gRPC services
- **Source:** A payments CLI's local daemon exposed a gRPC server that required no authentication, letting any local application drive it (<https://hackerone.com/reports/1369191>).
- **Pattern shape:** gRPC services default to no application-layer auth; developers assume TLS termination, a mesh, or localhost is the boundary. Server reflection then advertises every method to anyone who connects.
- **Key trick:** Probe reflection first (`grpcurl <host> list`); if it answers, enumerate services and invoke methods without credentials. On localhost daemons, the question is which other processes or web pages can reach the port — a socket bound to all interfaces or reachable via DNS rebinding turns a local assumption into a remote bug.
