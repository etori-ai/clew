# D153 · The directory publishes optional employee portraits

**Status:** provisional (accepted after an installation verifies publication, replacement and withdrawal with its real directory and image host) · **Date:** 2026-11-30 · **Area:** identity

**Decision.** The directory owns publication through the core SCIM User `photos` attribute. The people module stores the references on the person and prefers a thumbnail. Each deployment can nominate a dedicated image origin per organisation. After authenticating the viewer and finding the active person in their organisation, Clew reads a bounded JPEG or PNG from that origin and serves it under the viewer’s session. A failed lookup leaves the avatar with initials.

The browser receives the person’s stable Clew ID and a photo-presence flag. The shared person avatar owns the image address, size and fallback. An accepted calendar invitation can resolve its stored participant ID against the current directory. Where the UI has only a historical name or an external participant, that name supplies the initials. Directory integrations and operators follow the [provisioner contract](../guides/writing-a-provisioner.md#profile-photos) and [hosting guide](../guides/scim-sign-in-and-hosting.md#serving-employee-photos).

**Why.** Keeping image downloads out of provisioning lets the directory update a person while the image server is offline. Serving private bytes on demand keeps the upstream address out of the UI, allows the next read to observe withdrawal and avoids a second store with separate erasure and retry rules.

**Replaces.** Nothing.
