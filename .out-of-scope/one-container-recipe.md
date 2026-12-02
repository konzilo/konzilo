# A recipe for running a site in one container

Konzilo does not ship a Dockerfile that runs every program of a site in one container under a supervisor, as a second arrangement beside Compose.

## Why this is out of scope

- **One arrangement.** Compose is the one way the core ships, documents and tests to run a site (ADR 0002). A second way drifts from the first, and each release of the core would have to carry, document and test both.
- **The isolation is the point.** Compose gives each program its own container, network, read-only file system and limits (ADR 0005). In one container the programs share all of them, and each program's secrets are within the others' reach.
- **A site can already do it.** Each program finds its peers and its folders by settings whose defaults are where Compose puts them (ADR 0002, the Compose guide). A site that wants to hand out one image keeps its own recipe from those settings, as the demo site does, and keeps it in step with the releases it takes up.

## Prior requests

- #84: "Offer a recipe for running a site in one container", put off at triage of package #138 and closed by Thomas on 2026-12-02.
