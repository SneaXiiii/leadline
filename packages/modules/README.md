# Modules

Empty in Phase 1. Optional channel modules (email, WhatsApp, calling, transcription, summaries)
arrive after Phase 1, one package per module, as described in the root `README.md`.

Rules for every module (enforced by dependency-cruiser):

- A module may import `@leadline/core` and `@leadline/db`, never another module.
- The core never imports a module. Work reaches a module through the outbox.
- Every module ships a kill test: the core suite passes with the module switched off and failing.
